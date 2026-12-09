use std::process::Command;

use crate::services::auth::{sign_token, verify_token};
use crate::utils::validate::{email, password, text};

const SECRET: &str = "interop-secret-for-tests-only-32chars";
const NODE_TOKEN: &str = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c3Jfbm9kZV9maXh0dXJlIiwicm9sZSI6IndhcmdhIiwibmFtZSI6IldhcmdhIE5vZGUiLCJpYXQiOjE3OTY2MzIwNTMsImV4cCI6MTc5NzIzNjg1M30.DKi1DDWhCW-ji05pOfAtmUU8-npOwjri3ZmMYNqmSDA";
const NODE_BCRYPT_HASH: &str = "$2a$10$XF5G0ePG2mDnb11FB.jaL.f/0oiR5qB1iclhDluhrqlDfcKYvobS6";

#[test]
fn bcrypt_verifies_existing_bcryptjs_hashes() {
    assert!(bcrypt::verify("demo1234", NODE_BCRYPT_HASH).unwrap());
    let bcrypt_2b = NODE_BCRYPT_HASH.replacen("$2a$", "$2b$", 1);
    assert!(bcrypt::verify("demo1234", &bcrypt_2b).unwrap());
    assert!(!bcrypt::verify("wrong-password", NODE_BCRYPT_HASH).unwrap());
}

#[test]
fn rust_verifies_a_node_hs256_token_and_node_verifies_rust_token() {
    let claims = verify_token(NODE_TOKEN, SECRET).unwrap();
    assert_eq!(claims.sub, "usr_node_fixture");
    assert_eq!(claims.role, "warga");
    assert_eq!(claims.name, "Warga Node");

    let token = sign_token("usr_rust_fixture", "admin", "Admin Rust", SECRET, "7d").unwrap();
    let rust_claims = verify_token(&token, SECRET).unwrap();
    assert_eq!(rust_claims.sub, "usr_rust_fixture");
    let output = Command::new("node")
        .args([
            "--input-type=module",
            "-e",
            "import jwt from 'jsonwebtoken'; const claims = jwt.verify(process.argv[1], process.argv[2], {algorithms:['HS256']}); if (claims.sub !== 'usr_rust_fixture' || claims.role !== 'admin' || claims.name !== 'Admin Rust') process.exit(2);",
            &token,
            SECRET,
        ])
        .current_dir(crate::config::project_root())
        .output()
        .expect("Node is available for the cross-runtime JWT check");
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
}

#[test]
fn auth_validation_matches_node_messages_and_field_details() {
    assert_eq!(
        text(Some(&serde_json::json!("  Rina  ")), "Nama", 2, 60, true).unwrap(),
        "Rina"
    );
    let invalid = email(Some(&serde_json::json!("not-an-email"))).unwrap_err();
    let response = axum::response::IntoResponse::into_response(invalid);
    assert_eq!(
        response.status(),
        axum::http::StatusCode::UNPROCESSABLE_ENTITY
    );
    assert_eq!(
        password(Some(&serde_json::json!("short")))
            .unwrap_err()
            .to_string(),
        "Kata sandi minimal 8 karakter."
    );
}

#[test]
fn reset_token_hash_uses_lowercase_sha256_and_zero_expiry_is_rejected() {
    assert_eq!(
        crate::services::auth::hex_sha256("abc"),
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
    let expired = sign_token("usr_expired", "warga", "Expired", SECRET, "0s").unwrap();
    std::thread::sleep(std::time::Duration::from_millis(1100));
    assert!(verify_token(&expired, SECRET).is_err());
}
