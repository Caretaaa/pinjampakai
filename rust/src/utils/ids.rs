use rand::{rngs::SysRng, TryRng};

use crate::error::AppError;

pub fn random_hex(bytes: usize, uppercase: bool) -> Result<String, AppError> {
    let mut value = vec![0_u8; bytes];
    SysRng.try_fill_bytes(&mut value).map_err(|error| {
        tracing::error!(%error, "System random source failed");
        AppError::internal()
    })?;
    let encoded = value
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect::<String>();
    Ok(if uppercase {
        encoded.to_ascii_uppercase()
    } else {
        encoded
    })
}

pub fn new_id(prefix: &str) -> Result<String, AppError> {
    Ok(format!("{prefix}_{}", random_hex(8, false)?))
}
