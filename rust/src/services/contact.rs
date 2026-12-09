use serde_json::{json, Value};
use sqlx::{PgPool, Row};

use crate::{
    error::AppError,
    services::{
        audit::{record_audit, AuditEntry},
        auth::User,
        notifications::{notify, Notification},
    },
    utils::{ids::new_id, validate},
};

pub async fn request(
    pool: &PgPool,
    actor: &User,
    item_id: &str,
    payload: &Value,
) -> Result<Value, AppError> {
    let item=sqlx::query("SELECT i.id,i.name,i.owner_id,u.name owner_name FROM items i JOIN users u ON u.id=i.owner_id WHERE i.id=$1")
        .bind(item_id).fetch_optional(pool).await?.ok_or_else(||AppError::not_found("Barang tidak ditemukan."))?;
    let owner_id: String = item.get("owner_id");
    if owner_id == actor.id {
        return Err(AppError::validation(
            "Ini barang milikmu sendiri.",
            json!({"field":"item_id"}),
        ));
    }
    let message = validate::text(payload.get("message"), "Pesan", 5, 500, true)?;
    let existing=sqlx::query("SELECT status FROM contact_requests WHERE item_id=$1 AND from_user=$2 AND status IN ('pending','accepted') LIMIT 1")
        .bind(item_id).bind(&actor.id).fetch_optional(pool).await?;
    if let Some(row) = existing {
        if row.get::<String, _>("status") == "accepted" {
            return Err(AppError::conflict(
                "Kontak sudah disetujui. Cek halaman pesan kontak.",
            ));
        }
        return Err(AppError::conflict(
            "Permintaan kontak masih menunggu jawaban pemilik.",
        ));
    }
    let id = new_id("con")?;
    let item_name: String = item.get("name");
    let mut tx = pool.begin().await?;
    sqlx::query("INSERT INTO contact_requests(id,item_id,from_user,to_user,message,status,created_at,decided_at) VALUES($1,$2,$3,$4,$5,'pending',$6,NULL)")
        .bind(&id).bind(item_id).bind(&actor.id).bind(&owner_id).bind(&message).bind(crate::services::auth::now_iso()).execute(&mut *tx).await?;
    notify(
        &mut *tx,
        Notification {
            user_id: &owner_id,
            kind: "contact",
            title: &format!("Permintaan kontak: {item_name}"),
            body: &format!("{}: {message}", actor.name),
            link: Some("#/dashboard?panel=masuk"),
        },
    )
    .await?;
    record_audit(
        &mut *tx,
        AuditEntry {
            actor_id: Some(&actor.id),
            action: "contact.request",
            entity_type: "contact",
            entity_id: Some(&id),
            description: &format!("{} meminta kontak pemilik \"{item_name}\"", actor.name),
            metadata: json!({}),
        },
    )
    .await?;
    tx.commit().await?;
    Ok(json!({"id":id,"status":"pending"}))
}
