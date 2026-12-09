use crate::{
    error::AppError,
    services::{
        audit::{record_audit, AuditEntry},
        auth::User,
        notifications::{notify, Notification},
    },
};
use serde_json::{json, Value};
use sqlx::{PgPool, Row};

pub async fn state(pool: &PgPool) -> Result<Value, AppError> {
    let rows=sqlx::query("SELECT a.*,u.name actor_name FROM actions a LEFT JOIN users u ON u.id=a.actor_id WHERE a.undoable=TRUE AND a.undone=FALSE ORDER BY a.created_at ASC LIMIT 30").fetch_all(pool).await?;
    let stack=rows.into_iter().map(|r|json!({"id":r.get::<String,_>("id"),"type":r.get::<String,_>("type"),"description":r.get::<String,_>("description"),"payload":r.get::<sqlx::types::Json<Value>,_>("payload").0,"actor_id":r.get::<String,_>("actor_id"),"actor_name":r.get::<Option<String>,_>("actor_name"),"undoable":r.get::<bool,_>("undoable"),"undone":r.get::<bool,_>("undone"),"created_at":r.get::<String,_>("created_at")})).collect::<Vec<_>>();
    Ok(
        json!({"available":!stack.is_empty(),"top":stack.last(),"stack":stack.iter().rev().take(10).collect::<Vec<_>>(),"size":stack.len()}),
    )
}

pub async fn apply(pool: &PgPool, actor: &User) -> Result<Value, AppError> {
    let mut tx = pool.begin().await?;
    let action=sqlx::query("SELECT * FROM actions WHERE undoable=TRUE AND undone=FALSE ORDER BY created_at DESC LIMIT 1 FOR UPDATE").fetch_optional(&mut *tx).await?.ok_or_else(||AppError::not_found("Tidak ada aksi yang dapat dibatalkan."))?;
    let id: String = action.get("id");
    let kind: String = action.get("type");
    let owner: String = action.get("actor_id");
    let payload: Value = action.get::<sqlx::types::Json<Value>, _>("payload").0;
    if actor.role != "admin" && owner != actor.id {
        return Err(AppError::forbidden(
            "Kamu hanya dapat membatalkan aksi milik sendiri.",
        ));
    }
    let item_id = payload["itemId"]
        .as_str()
        .ok_or_else(|| AppError::bad_request("Data aksi tidak lengkap."))?;
    let message = match kind.as_str() {
        "item.create" => {
            let item = sqlx::query("SELECT name FROM items WHERE id=$1")
                .bind(item_id)
                .fetch_optional(&mut *tx)
                .await?
                .ok_or_else(|| AppError::conflict("Barang sudah tidak ada."))?;
            let used:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM loans WHERE item_id=$1 AND status='active') OR EXISTS(SELECT 1 FROM borrow_requests WHERE item_id=$1 AND status IN ('pending','queued','ready'))").bind(item_id).fetch_one(&mut *tx).await?;
            if used {
                return Err(AppError::conflict(
                    "Barang sudah melibatkan permintaan atau pinjaman aktif.",
                ));
            }
            sqlx::query(
                "UPDATE items SET moderation_status='deleted',availability='inactive' WHERE id=$1",
            )
            .bind(item_id)
            .execute(&mut *tx)
            .await?;
            format!("Penambahan ‘{}’ dibatalkan", item.get::<String, _>("name"))
        }
        "item.delete" => {
            let previous = payload["previous"]["moderation_status"]
                .as_str()
                .unwrap_or("active");
            let n=sqlx::query("UPDATE items SET moderation_status=$1,availability='available' WHERE id=$2 AND moderation_status='deleted'").bind(previous).bind(item_id).execute(&mut *tx).await?.rows_affected();
            if n == 0 {
                return Err(AppError::conflict("Barang tidak dapat dipulihkan."));
            }
            "Penghapusan barang dibatalkan".to_owned()
        }
        "item.update" => {
            let b = &payload["before"];
            let n=sqlx::query("UPDATE items SET name=COALESCE($1,name),description=COALESCE($2,description),category_id=COALESCE($3,category_id),condition=COALESCE($4,condition),block_id=COALESCE($5,block_id),pickup_address=COALESCE($6,pickup_address),maps_url=COALESCE($7,maps_url),whatsapp_enabled=COALESCE($8,whatsapp_enabled),max_days=COALESCE($9,max_days),rules=COALESCE($10,rules),deposit=COALESCE($11,deposit),fee=COALESCE($12,fee),photos=COALESCE($13,photos),availability=CASE WHEN availability='borrowed' THEN availability ELSE COALESCE($14,availability) END WHERE id=$15").bind(b["name"].as_str()).bind(b["description"].as_str()).bind(b["category_id"].as_str()).bind(b["condition"].as_str()).bind(b["block_id"].as_str()).bind(b["pickup_address"].as_str()).bind(b["maps_url"].as_str()).bind(b["whatsapp_enabled"].as_bool()).bind(b["max_days"].as_i64().map(|x|x as i32)).bind(b["rules"].as_str()).bind(b["deposit"].as_i64().map(|x|x as i32)).bind(b["fee"].as_i64().map(|x|x as i32)).bind(if b["photos"].is_null(){None}else{Some(sqlx::types::Json(b["photos"].clone()))}).bind(b["availability"].as_str()).bind(item_id).execute(&mut *tx).await?.rows_affected();
            if n == 0 {
                return Err(AppError::not_found("Barang tidak ditemukan."));
            }
            "Perubahan detail barang dikembalikan".to_owned()
        }
        _ => {
            return Err(AppError::bad_request(
                "Jenis aksi ini belum mendukung undo.",
            ))
        }
    };
    sqlx::query("UPDATE actions SET undone=TRUE WHERE id=$1")
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    record_audit(
        &mut *tx,
        AuditEntry {
            actor_id: Some(&actor.id),
            action: "undo",
            entity_type: "action",
            entity_id: Some(&id),
            description: &format!("{} melakukan undo: {message}", actor.name),
            metadata: json!({"original_action":kind}),
        },
    )
    .await?;
    if owner != actor.id {
        notify(
            &mut *tx,
            Notification {
                user_id: &owner,
                kind: "info",
                title: "Aksi dibatalkan admin",
                body: &message,
                link: Some("#/riwayat"),
            },
        )
        .await?;
    }
    tx.commit().await?;
    Ok(
        json!({"message":message,"action_id":id,"original":action.get::<String,_>("description"),"undone_at":crate::services::auth::now_iso(),"undo":state(pool).await?}),
    )
}
