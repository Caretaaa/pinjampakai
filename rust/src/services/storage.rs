use std::path::{Path, PathBuf};

use axum::{
    body::Bytes,
    http::{header, HeaderMap, StatusCode},
    response::Response,
};
use serde_json::json;
use tokio::{fs, io::AsyncWriteExt};

use crate::{config::Config, error::AppError, utils::ids::random_hex};

#[derive(Debug)]
pub struct UploadedFile {
    pub mime: String,
    pub bytes: Vec<u8>,
}

pub fn parse_multipart(
    content_type: &str,
    body: &[u8],
    max_bytes: usize,
    max_files: usize,
) -> Result<Vec<UploadedFile>, AppError> {
    let boundary = content_type
        .split(';')
        .map(str::trim)
        .find_map(|part| part.strip_prefix("boundary=").map(|b| b.trim_matches('"')))
        .filter(|b| !b.is_empty())
        .ok_or_else(|| AppError::bad_request("Body multipart tidak valid."))?;
    let delimiter = format!("--{boundary}");
    let marker = delimiter.as_bytes();
    let mut cursor = 0;
    let mut files = Vec::new();
    while let Some(start) = find_subslice(body, marker, cursor) {
        cursor = start + marker.len();
        if body.get(cursor..cursor + 2) == Some(b"--") {
            break;
        }
        if body.get(cursor..cursor + 2) == Some(b"\r\n") {
            cursor += 2
        }
        let Some(header_end) = find_subslice(body, b"\r\n\r\n", cursor) else {
            return Err(AppError::bad_request("Body multipart tidak valid."));
        };
        let header_text = String::from_utf8_lossy(&body[cursor..header_end]).to_ascii_lowercase();
        let content_start = header_end + 4;
        let Some(content_end) =
            find_subslice(body, format!("\r\n{delimiter}").as_bytes(), content_start)
        else {
            return Err(AppError::bad_request("Body multipart tidak valid."));
        };
        cursor = content_end + 2;
        let is_photo =
            header_text.contains("name=\"photos\"") || header_text.contains("name=photos");
        if !is_photo {
            continue;
        }
        if files.len() >= max_files {
            return Err(AppError::validation(
                format!("Maksimal {max_files} foto per barang."),
                json!({"field":"photos"}),
            ));
        }
        let mime = header_text
            .lines()
            .find_map(|line| line.strip_prefix("content-type:").map(str::trim))
            .unwrap_or_default();
        if !["image/jpeg", "image/png", "image/webp", "image/avif"].contains(&mime) {
            return Err(AppError::validation(
                "Format foto harus JPG, PNG, WEBP, atau AVIF.",
                json!({"field":"photos"}),
            ));
        }
        let bytes = &body[content_start..content_end];
        if bytes.len() > max_bytes {
            return Err(AppError::validation(
                format!(
                    "Ukuran foto maksimal {} MB.",
                    max_bytes.div_ceil(1024 * 1024)
                ),
                json!({"field":"photos"}),
            ));
        }
        let disposition = header_text
            .lines()
            .find(|line| line.starts_with("content-disposition:"))
            .unwrap_or_default();
        if !disposition.contains("filename=") {
            continue;
        }
        files.push(UploadedFile {
            mime: mime.to_owned(),
            bytes: bytes.to_vec(),
        });
    }
    if files.is_empty() {
        return Err(AppError::validation(
            "Pilih minimal satu foto.",
            json!({"field":"photos"}),
        ));
    }
    Ok(files)
}

fn find_subslice(haystack: &[u8], needle: &[u8], from: usize) -> Option<usize> {
    if needle.is_empty() || from > haystack.len() {
        return None;
    }
    haystack[from..]
        .windows(needle.len())
        .position(|w| w == needle)
        .map(|i| i + from)
}

fn extension(mime: &str) -> &'static str {
    match mime {
        "image/jpeg" => "jpg",
        "image/png" => "png",
        "image/webp" => "webp",
        "image/avif" => "avif",
        _ => "bin",
    }
}

pub async fn save_local(
    files: Vec<UploadedFile>,
    config: &Config,
) -> Result<Vec<String>, AppError> {
    if s3_enabled(config) {
        return Err(AppError::new(StatusCode::SERVICE_UNAVAILABLE,"INTERNAL_ERROR","Penyimpanan S3 belum dikonfigurasi untuk backend Rust; nonaktifkan kredensial S3 untuk memakai penyimpanan lokal."));
    }
    fs::create_dir_all(&config.upload_dir)
        .await
        .map_err(|error| {
            tracing::error!(%error,"Failed creating upload directory");
            AppError::internal()
        })?;
    let mut urls = Vec::with_capacity(files.len());
    for file in files {
        let name = format!(
            "{}-{}.{}",
            chrono::Utc::now().timestamp_millis(),
            random_hex(6, false)?,
            extension(&file.mime)
        );
        let path = config.upload_dir.join(&name);
        let mut target = fs::File::create(path).await.map_err(|error| {
            tracing::error!(%error,"Failed creating uploaded file");
            AppError::internal()
        })?;
        target.write_all(&file.bytes).await.map_err(|error| {
            tracing::error!(%error,"Failed writing uploaded file");
            AppError::internal()
        })?;
        urls.push(format!("/uploads/{name}"));
    }
    Ok(urls)
}

pub async fn read_local(
    key: &str,
    config: &Config,
) -> Result<Option<(Vec<u8>, &'static str)>, AppError> {
    let normalized = key.replace('\\', "/");
    if !normalized.starts_with("uploads/")
        || normalized.contains("..")
        || !normalized
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "._/-".contains(c))
    {
        return Ok(None);
    }
    let name = normalized.strip_prefix("uploads/").unwrap_or_default();
    if name.is_empty() || name.contains('/') {
        return Ok(None);
    }
    if s3_enabled(config) {
        return Err(AppError::new(
            StatusCode::SERVICE_UNAVAILABLE,
            "INTERNAL_ERROR",
            "S3 storage proxy belum tersedia pada backend Rust.",
        ));
    }
    let root =
        std::fs::canonicalize(&config.upload_dir).unwrap_or_else(|_| config.upload_dir.clone());
    let path = PathBuf::from(&root).join(name);
    let safe = path.strip_prefix(Path::new(&root)).is_ok();
    if !safe {
        return Ok(None);
    }
    match fs::read(path).await {
        Ok(bytes) => {
            let mime = match name
                .rsplit('.')
                .next()
                .unwrap_or_default()
                .to_ascii_lowercase()
                .as_str()
            {
                "jpg" | "jpeg" => "image/jpeg",
                "png" => "image/png",
                "webp" => "image/webp",
                "avif" => "image/avif",
                _ => "application/octet-stream",
            };
            Ok(Some((bytes, mime)))
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => {
            tracing::error!(%error,"Failed reading uploaded file");
            Err(AppError::internal())
        }
    }
}

fn s3_enabled(config: &Config) -> bool {
    !config.aws_endpoint_url_s3.is_empty()
        && !config.aws_access_key_id.is_empty()
        && !config.aws_secret_access_key.is_empty()
        && !config.aws_region.is_empty()
        && !config.s3_bucket.is_empty()
}

pub fn storage_response(bytes: Vec<u8>, mime: &'static str) -> Response {
    let mut response = Response::new(axum::body::Body::from(Bytes::from(bytes)));
    *response.status_mut() = StatusCode::OK;
    response
        .headers_mut()
        .insert(header::CONTENT_TYPE, header::HeaderValue::from_static(mime));
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        header::HeaderValue::from_static("public, max-age=31536000, immutable"),
    );
    response.headers_mut().insert(
        header::X_CONTENT_TYPE_OPTIONS,
        header::HeaderValue::from_static("nosniff"),
    );
    response
}

pub fn multipart_headers(headers: &HeaderMap) -> Result<String, AppError> {
    let value = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default();
    if !value
        .to_ascii_lowercase()
        .starts_with("multipart/form-data")
    {
        return Err(AppError::bad_request("Body harus multipart/form-data."));
    }
    Ok(value.to_owned())
}
