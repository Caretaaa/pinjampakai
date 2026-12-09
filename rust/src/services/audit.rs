use serde_json::Value;
use sqlx::{Executor, Postgres};

use crate::{error::AppError, utils::ids::new_id};

pub struct AuditEntry<'a> {
    pub actor_id: Option<&'a str>,
    pub action: &'a str,
    pub entity_type: &'a str,
    pub entity_id: Option<&'a str>,
    pub description: &'a str,
    pub metadata: Value,
}

pub async fn record_audit<'e, E>(executor: E, entry: AuditEntry<'_>) -> Result<(), AppError>
where
    E: Executor<'e, Database = Postgres>,
{
    sqlx::query("INSERT INTO audit_logs (id,actor_id,action,entity_type,entity_id,description,metadata,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)")
        .bind(new_id("aud")?).bind(entry.actor_id).bind(entry.action).bind(entry.entity_type)
        .bind(entry.entity_id).bind(entry.description).bind(sqlx::types::Json(entry.metadata))
        .bind(crate::services::auth::now_iso()).execute(executor).await?;
    Ok(())
}

#[allow(dead_code)]
pub async fn push_action<'e, E>(
    executor: E,
    actor_id: &str,
    kind: &str,
    description: &str,
    payload: Value,
    undoable: bool,
) -> Result<String, AppError>
where
    E: Executor<'e, Database = Postgres>,
{
    let id = new_id("act")?;
    sqlx::query("INSERT INTO actions (id,actor_id,type,description,payload,undoable,undone,created_at) VALUES ($1,$2,$3,$4,$5,$6,FALSE,$7)")
        .bind(&id).bind(actor_id).bind(kind).bind(description).bind(sqlx::types::Json(payload)).bind(undoable)
        .bind(crate::services::auth::now_iso()).execute(executor).await?;
    Ok(id)
}
