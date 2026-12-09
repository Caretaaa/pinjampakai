use std::{
    env,
    path::{Path, PathBuf},
};

#[derive(Clone, Debug)]
#[allow(dead_code)] // Fase 1 menyiapkan seluruh konfigurasi yang akan dipakai fase migrasi berikutnya.
pub struct Config {
    pub port: u16,
    pub node_env: String,
    pub jwt_secret: String,
    pub jwt_expires_in: String,
    pub database_url: String,
    pub pglite_path: PathBuf,
    pub pg_pool_max: u32,
    pub admin_registration_code: String,
    pub midtrans_server_key: String,
    pub midtrans_env: String,
    pub midtrans_base_url: String,
    pub app_base_url: String,
    pub demo_mode: bool,
    pub upload_dir: PathBuf,
    pub max_upload_bytes: usize,
    pub max_photos_per_item: usize,
    pub aws_endpoint_url_s3: String,
    pub aws_access_key_id: String,
    pub aws_secret_access_key: String,
    pub aws_region: String,
    pub s3_bucket: String,
    pub community_name: String,
    pub community_city: String,
}

impl Config {
    pub fn from_env() -> Self {
        let _ = dotenvy::dotenv();
        Self::from_lookup(|key| env::var(key).ok())
    }

    #[cfg(test)]
    pub fn test_defaults() -> Self {
        Self::from_lookup(|_| None)
    }

    fn from_lookup(mut value: impl FnMut(&str) -> Option<String>) -> Self {
        let root = project_root();
        let pglite_path = env_path(&root, value("PGLITE_PATH"), root.join(".data/pglite"));
        let upload_dir = env_path(&root, value("UPLOAD_DIR"), root.join("public/uploads"));
        let port = value("PORT")
            .and_then(|raw| raw.parse::<u16>().ok())
            .filter(|port| *port != 0)
            .unwrap_or(3000);
        let max_upload_bytes = value("MAX_UPLOAD_BYTES")
            .and_then(|raw| raw.parse::<usize>().ok())
            .filter(|size| *size > 0)
            .unwrap_or(5 * 1024 * 1024);
        let pg_pool_max = value("PG_POOL_MAX")
            .and_then(|raw| raw.parse::<u32>().ok())
            .filter(|size| *size > 0)
            .unwrap_or(5);
        let midtrans_server_key = value("MIDTRANS_SERVER_KEY").unwrap_or_default();
        let midtrans_env = value("MIDTRANS_ENV").unwrap_or_else(|| {
            if midtrans_server_key.starts_with("SB-") {
                "sandbox"
            } else {
                "production"
            }
            .to_owned()
        });

        Self {
            port,
            node_env: value("NODE_ENV").unwrap_or_else(|| "development".to_owned()),
            jwt_secret: value("JWT_SECRET")
                .unwrap_or_else(|| "pinjampakai-dev-secret-change-me".to_owned()),
            jwt_expires_in: value("JWT_EXPIRES_IN").unwrap_or_else(|| "7d".to_owned()),
            database_url: value("DATABASE_URL").unwrap_or_default(),
            pglite_path,
            pg_pool_max,
            admin_registration_code: value("ADMIN_REGISTRATION_CODE")
                .unwrap_or_else(|| "PINJAM-ADMIN".to_owned()),
            midtrans_server_key,
            midtrans_env,
            midtrans_base_url: value("MIDTRANS_BASE_URL").unwrap_or_default(),
            app_base_url: value("APP_BASE_URL").unwrap_or_default(),
            demo_mode: value("DEMO_MODE").unwrap_or_else(|| "true".to_owned()) != "false",
            upload_dir,
            max_upload_bytes,
            max_photos_per_item: 6,
            aws_endpoint_url_s3: value("AWS_ENDPOINT_URL_S3").unwrap_or_default(),
            aws_access_key_id: value("AWS_ACCESS_KEY_ID").unwrap_or_default(),
            aws_secret_access_key: value("AWS_SECRET_ACCESS_KEY").unwrap_or_default(),
            aws_region: value("AWS_REGION").unwrap_or_default(),
            s3_bucket: value("S3_BUCKET").unwrap_or_else(|| "foto-barang".to_owned()),
            community_name: value("COMMUNITY_NAME")
                .unwrap_or_else(|| "RT 05 / RW 08 Sukamaju".to_owned()),
            community_city: "Bandung".to_owned(),
        }
    }

    pub fn validate(&self) -> Result<(), &'static str> {
        if self.node_env == "production"
            && (self.jwt_secret == "pinjampakai-dev-secret-change-me" || self.jwt_secret.len() < 32)
        {
            return Err(
                "JWT_SECRET wajib diganti dengan nilai acak minimal 32 karakter di production.",
            );
        }
        Ok(())
    }
}

pub fn project_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("..")
}

fn env_path(root: &Path, value: Option<String>, fallback: PathBuf) -> PathBuf {
    value
        .map(PathBuf::from)
        .map(|path| {
            if path.is_absolute() {
                path
            } else {
                root.join(path)
            }
        })
        .unwrap_or(fallback)
}

#[cfg(test)]
mod tests {
    use super::Config;
    use std::{collections::HashMap, path::PathBuf};

    #[test]
    fn defaults_match_the_node_configuration() {
        let config = Config::from_lookup(|_| None);
        assert_eq!(config.port, 3000);
        assert_eq!(config.node_env, "development");
        assert_eq!(config.jwt_expires_in, "7d");
        assert_eq!(config.pg_pool_max, 5);
        assert!(config.demo_mode);
        assert_eq!(config.max_upload_bytes, 5 * 1024 * 1024);
        assert_eq!(config.max_photos_per_item, 6);
        assert_eq!(config.s3_bucket, "foto-barang");
        assert_eq!(config.community_city, "Bandung");
        assert!(config.validate().is_ok());
    }

    #[test]
    fn environment_values_are_parsed_without_accessing_process_environment() {
        let values = HashMap::from([
            ("PORT", "4312"),
            ("NODE_ENV", "production"),
            ("JWT_SECRET", "test-only-secret"),
            ("JWT_EXPIRES_IN", "2d"),
            ("DATABASE_URL", "postgres://test"),
            ("PGLITE_PATH", "data/test-db"),
            ("PG_POOL_MAX", "9"),
            ("ADMIN_REGISTRATION_CODE", "test-admin"),
            ("MIDTRANS_SERVER_KEY", "SB-test"),
            ("MIDTRANS_ENV", "sandbox"),
            ("APP_BASE_URL", "https://community.test"),
            ("DEMO_MODE", "false"),
            ("UPLOAD_DIR", "data/uploads"),
            ("MAX_UPLOAD_BYTES", "12345"),
            ("AWS_ENDPOINT_URL_S3", "https://s3.test"),
            ("AWS_ACCESS_KEY_ID", "test-access"),
            ("AWS_SECRET_ACCESS_KEY", "test-secret"),
            ("AWS_REGION", "test-region"),
            ("S3_BUCKET", "test-bucket"),
            ("COMMUNITY_NAME", "Komunitas Uji"),
        ]);
        let config = Config::from_lookup(|key| values.get(key).map(|value| value.to_string()));
        let root = super::project_root();

        assert_eq!(config.port, 4312);
        assert_eq!(config.node_env, "production");
        assert_eq!(config.jwt_secret, "test-only-secret");
        assert_eq!(config.jwt_expires_in, "2d");
        assert_eq!(config.database_url, "postgres://test");
        assert_eq!(config.pglite_path, root.join(PathBuf::from("data/test-db")));
        assert_eq!(config.pg_pool_max, 9);
        assert_eq!(config.admin_registration_code, "test-admin");
        assert_eq!(config.midtrans_server_key, "SB-test");
        assert_eq!(config.midtrans_env, "sandbox");
        assert_eq!(config.app_base_url, "https://community.test");
        assert!(!config.demo_mode);
        assert_eq!(config.upload_dir, root.join(PathBuf::from("data/uploads")));
        assert_eq!(config.max_upload_bytes, 12345);
        assert_eq!(config.aws_endpoint_url_s3, "https://s3.test");
        assert_eq!(config.aws_access_key_id, "test-access");
        assert_eq!(config.aws_secret_access_key, "test-secret");
        assert_eq!(config.aws_region, "test-region");
        assert_eq!(config.s3_bucket, "test-bucket");
        assert_eq!(config.community_name, "Komunitas Uji");
        assert!(config.validate().is_err());
    }

    #[test]
    fn production_requires_a_non_default_secret_of_at_least_32_characters() {
        let mut config = Config::from_lookup(|_| None);
        config.node_env = "production".to_owned();
        assert!(config.validate().is_err());
        config.jwt_secret = "short-secret".to_owned();
        assert!(config.validate().is_err());
        config.jwt_secret = "a-long-test-only-secret-with-32-chars".to_owned();
        assert!(config.validate().is_ok());
    }
}
