use serde_json::{json, Value};

use crate::error::AppError;

pub fn text(
    value: Option<&Value>,
    field: &str,
    min: usize,
    max: usize,
    required: bool,
) -> Result<String, AppError> {
    let Some(value) = value else {
        return if required {
            Err(validation(format!("{field} wajib diisi."), field))
        } else {
            Ok(String::new())
        };
    };
    if value.is_null() || value.as_str() == Some("") {
        return if required {
            Err(validation(format!("{field} wajib diisi."), field))
        } else {
            Ok(String::new())
        };
    }
    let Some(raw) = value.as_str() else {
        return Err(validation(format!("{field} harus berupa teks."), field));
    };
    let cleaned: String = raw
        .chars()
        .filter(|ch| !ch.is_control())
        .collect::<String>()
        .trim()
        .to_owned();
    let length = cleaned.chars().count();
    if length < min {
        return Err(validation(
            format!("{field} minimal {min} karakter."),
            field,
        ));
    }
    if length > max {
        return Err(validation(
            format!("{field} maksimal {max} karakter."),
            field,
        ));
    }
    Ok(cleaned)
}

pub fn email(value: Option<&Value>) -> Result<String, AppError> {
    let cleaned = text(value, "Email", 5, 160, true)?.to_lowercase();
    let mut parts = cleaned.split('@');
    let local = parts.next().unwrap_or_default();
    let domain = parts.next().unwrap_or_default();
    if parts.next().is_some()
        || local.is_empty()
        || domain.len() < 4
        || !domain.contains('.')
        || cleaned.chars().any(char::is_whitespace)
    {
        return Err(validation("Format email tidak valid.".into(), "email"));
    }
    Ok(cleaned)
}

pub fn password(value: Option<&Value>) -> Result<String, AppError> {
    let Some(password) = value.and_then(Value::as_str) else {
        return Err(validation(
            "Kata sandi minimal 8 karakter.".into(),
            "password",
        ));
    };
    if password.chars().count() < 8 {
        return Err(validation(
            "Kata sandi minimal 8 karakter.".into(),
            "password",
        ));
    }
    if password.chars().count() > 128 {
        return Err(validation("Kata sandi terlalu panjang.".into(), "password"));
    }
    Ok(password.to_owned())
}

#[allow(dead_code)]
pub fn one_of(value: &Value, field: &str, allowed: &[&str]) -> Result<String, AppError> {
    let choice = value.as_str().unwrap_or_default();
    if !allowed.contains(&choice) {
        return Err(AppError::validation(
            format!("{field} tidak valid."),
            json!({"field":field,"allowed":allowed}),
        ));
    }
    Ok(choice.to_owned())
}

pub fn integer(
    value: Option<&Value>,
    field: &str,
    min: i64,
    max: i64,
    required: bool,
    fallback: i64,
) -> Result<i64, AppError> {
    let Some(value) = value.filter(|v| !v.is_null() && *v != "") else {
        return if required {
            Err(AppError::validation(
                format!("{field} wajib diisi."),
                json!({"field":field}),
            ))
        } else {
            Ok(fallback)
        };
    };
    let number = value
        .as_i64()
        .or_else(|| value.as_u64().and_then(|n| i64::try_from(n).ok()))
        .or_else(|| {
            value
                .as_str()
                .and_then(|s| s.parse::<f64>().ok())
                .filter(|n| {
                    n.is_finite()
                        && n.fract() == 0.0
                        && *n >= i64::MIN as f64
                        && *n <= i64::MAX as f64
                })
                .map(|n| n as i64)
        });
    let Some(number) = number.filter(|n| *n >= min && *n <= max) else {
        return Err(AppError::validation(
            format!("{field} harus bilangan bulat {min}–{max}."),
            json!({"field":field}),
        ));
    };
    Ok(number)
}

pub fn photo_url(value: &str) -> Result<String, AppError> {
    let cleaned = value.trim();
    let valid_local = ["/uploads/", "/assets/", "/api/uploads/storage/"]
        .iter()
        .any(|prefix| cleaned.starts_with(prefix));
    let valid_remote = ["http://", "https://"].iter().any(|scheme| {
        cleaned
            .get(..scheme.len())
            .is_some_and(|p| p.eq_ignore_ascii_case(scheme))
            && cleaned[scheme.len()..]
                .split('/')
                .next()
                .is_some_and(|host| !host.is_empty() && !host.chars().any(char::is_whitespace))
    });
    if cleaned.is_empty()
        || (!valid_local && !valid_remote)
        || cleaned.chars().any(char::is_control)
    {
        return Err(AppError::validation(
            "Foto harus berupa URL http(s) atau hasil unggahan.",
            json!({"field":"photos"}),
        ));
    }
    Ok(cleaned.chars().take(500).collect())
}

fn validation(message: String, field: &str) -> AppError {
    AppError::validation(message, json!({"field":field}))
}
