use serde_json::{json, Value};
use sqlx::{PgPool, Row};

use crate::{
    error::AppError,
    services::{
        audit::{push_action, record_audit, AuditEntry},
        auth::User,
        notifications::{notify, Notification},
    },
    utils::{ids::new_id, validate},
};

const CONDITIONS: &[&str] = &["Baru", "Sangat Baik", "Baik", "Perlu Perhatian"];

#[derive(Clone)]
struct ItemFields {
    name: String,
    description: String,
    category_id: String,
    condition: String,
    block_id: String,
    pickup_address: Option<String>,
    maps_url: Option<String>,
    whatsapp_enabled: bool,
    availability: String,
    max_days: i64,
    rules: String,
    deposit: i64,
    fee: i64,
    photos: Vec<String>,
}

fn value<'a>(
    payload: &'a Value,
    current: &'a Value,
    key: &str,
    partial: bool,
) -> Option<&'a Value> {
    payload
        .get(key)
        .or_else(|| if partial { current.get(key) } else { None })
}

fn fields(payload: &Value, current: &Value, partial: bool) -> Result<ItemFields, AppError> {
    let text = |key: &str, label: &str, min: usize, max: usize| {
        let v = value(payload, current, key, partial);
        validate::text(v, label, min, max, true)
    };
    let name = text("name", "Nama barang", 3, 80)?;
    let description = text("description", "Deskripsi", 10, 2000)?;
    let category_id = text("category_id", "Kategori", 1, 100)?;
    let condition_value = value(payload, current, "condition", partial).unwrap_or(&Value::Null);
    let condition = validate::one_of(condition_value, "Kondisi", CONDITIONS)?;
    let block_id = text("block_id", "Blok", 1, 40)?;
    let pickup_address = if partial
        && !payload
            .as_object()
            .is_some_and(|o| o.contains_key("pickup_address"))
    {
        current["pickup_address"].as_str().map(str::to_owned)
    } else {
        Some(validate::text(
            payload.get("pickup_address"),
            "Alamat pengambilan",
            8,
            300,
            true,
        )?)
    };
    let maps_url = if partial
        && !payload
            .as_object()
            .is_some_and(|o| o.contains_key("maps_url"))
    {
        current["maps_url"].as_str().map(str::to_owned)
    } else {
        let v = Some(validate::text(
            payload.get("maps_url"),
            "Tautan Google Maps",
            1,
            500,
            true,
        )?);
        if let Some(url) = v {
            let lower = url.to_ascii_lowercase();
            let valid = lower == "https://maps.google.com"
                || lower.starts_with("https://maps.google.com/")
                || lower.starts_with("https://maps.app.goo.gl/")
                || lower.starts_with("https://google.com/maps")
                || lower.starts_with("https://www.google.com/maps");
            if !valid {
                return Err(AppError::validation(
                    "Gunakan tautan Google Maps yang diawali https://.",
                    json!({"field":"maps_url"}),
                ));
            }
            Some(url)
        } else {
            None
        }
    };
    let whatsapp_enabled = value(payload, current, "whatsapp_enabled", partial)
        .and_then(Value::as_bool)
        .unwrap_or(false);
    if value(payload, current, "whatsapp_enabled", partial).is_some_and(|v| !v.is_boolean()) {
        return Err(AppError::validation(
            "Pilihan WhatsApp tidak valid.",
            json!({"field":"whatsapp_enabled"}),
        ));
    }
    let integer_field = |key: &str, label: &str, min: i64, max: i64, default: i64| match value(
        payload, current, key, partial,
    ) {
        Some(v) => validate::integer(Some(v), label, min, max, true, default),
        None => Ok(default),
    };
    let max_days = integer_field("max_days", "Durasi maksimal", 1, 30, 7)?;
    let deposit = integer_field("deposit", "Deposit", 0, 5_000_000, 0)?;
    let fee = integer_field("fee", "Biaya pemeliharaan", 0, 5_000_000, 0)?;
    let rules = match value(payload, current, "rules", partial) {
        Some(Value::Null) => String::new(),
        Some(v) => validate::text(Some(v), "Aturan penggunaan", 0, 1000, false)?,
        None => String::new(),
    };
    let photos_value = value(payload, current, "photos", partial);
    let photos = match photos_value {
        None => Vec::new(),
        Some(Value::Null) => {
            return Err(AppError::validation(
                "Unggah 1–6 foto barang.",
                json!({"field":"photos"}),
            ))
        }
        Some(Value::Array(values)) if values.len() <= 6 => values
            .iter()
            .map(|v| {
                v.as_str()
                    .ok_or_else(|| {
                        AppError::validation("URL foto tidak valid.", json!({"field":"photos"}))
                    })
                    .and_then(validate::photo_url)
            })
            .collect::<Result<Vec<_>, _>>()?,
        Some(Value::Array(_)) => {
            return Err(AppError::validation(
                "Unggah 1–6 foto barang.",
                json!({"field":"photos"}),
            ))
        }
        Some(_) => {
            return Err(AppError::validation(
                "Unggah 1–6 foto barang.",
                json!({"field":"photos"}),
            ))
        }
    };
    let available_now = value(payload, current, "available_now", partial).and_then(Value::as_bool);
    let availability = match available_now {
        Some(true) => "available",
        Some(false) => "inactive",
        None => current
            .get("availability")
            .and_then(Value::as_str)
            .unwrap_or("available"),
    }
    .to_owned();
    Ok(ItemFields {
        name,
        description,
        category_id,
        condition,
        block_id,
        pickup_address,
        maps_url,
        whatsapp_enabled,
        availability,
        max_days,
        rules,
        deposit,
        fee,
        photos,
    })
}

async fn validate_relations(pool: &PgPool, fields: &ItemFields) -> Result<(), AppError> {
    let category = sqlx::query("SELECT id FROM categories WHERE id=$1")
        .bind(&fields.category_id)
        .fetch_optional(pool)
        .await?;
    if category.is_none() {
        return Err(AppError::validation(
            "Kategori tidak ditemukan.",
            json!({"field":"category_id"}),
        ));
    }
    let child: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM categories WHERE parent_id=$1)")
            .bind(&fields.category_id)
            .fetch_one(pool)
            .await?;
    if child {
        return Err(AppError::validation(
            "Pilih subkategori yang lebih spesifik.",
            json!({"field":"category_id"}),
        ));
    }
    let block: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM blocks WHERE id=$1)")
        .bind(&fields.block_id)
        .fetch_one(pool)
        .await?;
    if !block {
        return Err(AppError::validation(
            "Blok tidak ditemukan.",
            json!({"field":"block_id"}),
        ));
    }
    Ok(())
}

fn whatsapp_phone_valid(phone: Option<String>) -> bool {
    phone.is_some_and(|p| p.chars().filter(|c| c.is_ascii_digit()).count() >= 8)
}

pub async fn create(pool: &PgPool, owner: &User, payload: &Value) -> Result<String, AppError> {
    let fields = fields(payload, &Value::Null, false)?;
    validate_relations(pool, &fields).await?;
    if fields.whatsapp_enabled {
        let phone = sqlx::query_scalar::<_, Option<String>>("SELECT phone FROM users WHERE id=$1")
            .bind(&owner.id)
            .fetch_one(pool)
            .await?;
        if !whatsapp_phone_valid(phone) {
            return Err(AppError::validation(
                "Tambahkan nomor WhatsApp aktif di profil sebelum mengaktifkan tombol WhatsApp.",
                json!({"field":"whatsapp_enabled"}),
            ));
        }
    }
    let require: Option<Value> =
        sqlx::query_scalar("SELECT value FROM settings WHERE key='require_admin_verification'")
            .fetch_optional(pool)
            .await?;
    let moderation = if require
        .as_ref()
        .is_some_and(|value| value == &Value::Bool(true) || value.as_str() == Some("true"))
    {
        "pending"
    } else {
        "active"
    };
    let availability = if payload.get("available_now").and_then(Value::as_bool) == Some(false) {
        "inactive"
    } else {
        &fields.availability
    };
    let id = new_id("itm")?;
    let created = crate::services::auth::now_iso();
    let mut tx = pool.begin().await?;
    sqlx::query("INSERT INTO items(id,owner_id,category_id,name,description,condition,block_id,pickup_address,maps_url,whatsapp_enabled,availability,max_days,rules,deposit,fee,photos,is_verified,moderation_status,borrow_count,view_count,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,FALSE,$17,0,0,$18)")
        .bind(&id).bind(&owner.id).bind(&fields.category_id).bind(&fields.name).bind(&fields.description).bind(&fields.condition).bind(&fields.block_id)
        .bind(&fields.pickup_address).bind(&fields.maps_url).bind(fields.whatsapp_enabled).bind(availability).bind(fields.max_days as i32).bind(&fields.rules)
        .bind(fields.deposit as i32).bind(fields.fee as i32).bind(sqlx::types::Json(&fields.photos)).bind(moderation).bind(&created).execute(&mut *tx).await?;
    push_action(
        &mut *tx,
        &owner.id,
        "item.create",
        &format!("Menambahkan barang \"{}\"", fields.name),
        json!({"itemId":id}),
        true,
    )
    .await?;
    record_audit(
        &mut *tx,
        AuditEntry {
            actor_id: Some(&owner.id),
            action: "item.create",
            entity_type: "item",
            entity_id: Some(&id),
            description: &format!("{} menambahkan barang \"{}\"", owner.name, fields.name),
            metadata: json!({"moderation":moderation}),
        },
    )
    .await?;
    if moderation == "pending" {
        let admins = sqlx::query("SELECT id FROM users WHERE role='admin' AND status='active'")
            .fetch_all(&mut *tx)
            .await?;
        for admin in admins {
            let admin_id: String = admin.get("id");
            notify(
                &mut *tx,
                Notification {
                    user_id: &admin_id,
                    kind: "moderation",
                    title: "Barang baru menunggu verifikasi",
                    body: &format!("{} dari {} perlu ditinjau.", fields.name, owner.name),
                    link: Some("#/admin?panel=moderation"),
                },
            )
            .await?;
        }
    }
    tx.commit().await?;
    Ok(id)
}

pub async fn update(
    pool: &PgPool,
    id: &str,
    actor: &User,
    payload: &Value,
) -> Result<(), AppError> {
    let current: Value = sqlx::query_scalar("SELECT to_jsonb(i) FROM items i WHERE id=$1")
        .bind(id)
        .fetch_optional(pool)
        .await?
        .ok_or_else(|| AppError::not_found("Barang tidak ditemukan."))?;
    if current["owner_id"] != actor.id && actor.role != "admin" {
        return Err(AppError::forbidden(
            "Hanya pemilik barang atau admin yang dapat mengubah barang ini.",
        ));
    }
    if current["moderation_status"] == "deleted" {
        return Err(AppError::not_found("Barang sudah dihapus."));
    }
    let mut fields = fields(payload, &current, true)?;
    validate_relations(pool, &fields).await?;
    if fields.whatsapp_enabled {
        let phone = sqlx::query_scalar::<_, Option<String>>("SELECT phone FROM users WHERE id=$1")
            .bind(current["owner_id"].as_str().unwrap_or_default())
            .fetch_one(pool)
            .await?;
        if !whatsapp_phone_valid(phone) {
            return Err(AppError::validation(
                "Tambahkan nomor WhatsApp aktif di profil sebelum mengaktifkan tombol WhatsApp.",
                json!({"field":"whatsapp_enabled"}),
            ));
        }
    }
    let mut availability = current["availability"]
        .as_str()
        .unwrap_or("available")
        .to_owned();
    if let Some(now) = payload.get("available_now").and_then(Value::as_bool) {
        let active: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM loans WHERE item_id=$1 AND status='active')",
        )
        .bind(id)
        .fetch_one(pool)
        .await?;
        if !now && active {
            return Err(AppError::conflict(
                "Barang sedang dipinjam. Baru bisa dijeda setelah dikembalikan.",
            ));
        }
        if !active {
            availability = if now { "available" } else { "inactive" }.to_owned();
        }
    }
    fields.availability = availability.clone();
    let before = json!({"name":current["name"],"description":current["description"],"category_id":current["category_id"],"condition":current["condition"],"block_id":current["block_id"],"pickup_address":current["pickup_address"],"maps_url":current["maps_url"],"whatsapp_enabled":current["whatsapp_enabled"],"max_days":current["max_days"],"rules":current["rules"],"deposit":current["deposit"],"fee":current["fee"],"photos":current["photos"],"availability":current["availability"]});
    let mut tx = pool.begin().await?;
    sqlx::query("UPDATE items SET name=$1,description=$2,category_id=$3,condition=$4,block_id=$5,pickup_address=$6,maps_url=$7,whatsapp_enabled=$8,max_days=$9,rules=$10,deposit=$11,fee=$12,photos=$13,availability=$14 WHERE id=$15")
        .bind(&fields.name).bind(&fields.description).bind(&fields.category_id).bind(&fields.condition).bind(&fields.block_id).bind(&fields.pickup_address).bind(&fields.maps_url).bind(fields.whatsapp_enabled).bind(fields.max_days as i32).bind(&fields.rules).bind(fields.deposit as i32).bind(fields.fee as i32).bind(sqlx::types::Json(&fields.photos)).bind(&availability).bind(id).execute(&mut *tx).await?;
    push_action(
        &mut *tx,
        &actor.id,
        "item.update",
        &format!("Memperbarui \"{}\"", fields.name),
        json!({"itemId":id,"before":before}),
        true,
    )
    .await?;
    record_audit(
        &mut *tx,
        AuditEntry {
            actor_id: Some(&actor.id),
            action: "item.update",
            entity_type: "item",
            entity_id: Some(id),
            description: &format!("{} memperbarui detail \"{}\"", actor.name, fields.name),
            metadata: json!({}),
        },
    )
    .await?;
    tx.commit().await?;
    Ok(())
}

pub async fn delete(pool: &PgPool, id: &str, actor: &User) -> Result<(), AppError> {
    let item = sqlx::query("SELECT owner_id,name,moderation_status FROM items WHERE id=$1")
        .bind(id)
        .fetch_optional(pool)
        .await?
        .ok_or_else(|| AppError::not_found("Barang tidak ditemukan."))?;
    if item.get::<String, _>("owner_id") != actor.id && actor.role != "admin" {
        return Err(AppError::forbidden(
            "Hanya pemilik barang atau admin yang dapat menghapus barang ini.",
        ));
    }
    let active: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM loans WHERE item_id=$1 AND status='active')",
    )
    .bind(id)
    .fetch_one(pool)
    .await?;
    if active {
        return Err(AppError::conflict(
            "Barang sedang dipinjam. Selesaikan pengembalian terlebih dahulu.",
        ));
    }
    let open:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM borrow_requests WHERE item_id=$1 AND status IN ('pending','queued','ready'))").bind(id).fetch_one(pool).await?;
    if open {
        return Err(AppError::conflict(
            "Masih ada permintaan atau antrean aktif untuk barang ini.",
        ));
    }
    let name: String = item.get("name");
    let previous: String = item.get("moderation_status");
    let mut tx = pool.begin().await?;
    sqlx::query("UPDATE items SET moderation_status='deleted',availability='inactive' WHERE id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE borrow_requests SET status='cancelled',decided_at=$2 WHERE item_id=$1 AND status IN ('pending','queued','ready')").bind(id).bind(crate::services::auth::now_iso()).execute(&mut *tx).await?;
    push_action(
        &mut *tx,
        &actor.id,
        "item.delete",
        &format!("Menghapus \"{name}\""),
        json!({"itemId":id,"previous":{"moderation_status":previous}}),
        true,
    )
    .await?;
    record_audit(
        &mut *tx,
        AuditEntry {
            actor_id: Some(&actor.id),
            action: "item.delete",
            entity_type: "item",
            entity_id: Some(id),
            description: &format!("{} menghapus barang \"{name}\"", actor.name),
            metadata: json!({}),
        },
    )
    .await?;
    tx.commit().await?;
    Ok(())
}

pub async fn list_mine(pool: &PgPool, owner_id: &str) -> Result<Vec<Value>, AppError> {
    let items=sqlx::query("SELECT to_jsonb(i)||jsonb_build_object('category_name',c.name,'category_slug',c.slug,'block_name',b.name,'owner_name',u.name,'owner_avatar',u.avatar_url,'owner_rating',u.rating,'owner_reviews',u.review_count,'queue_count',(SELECT count(*) FROM queue_entries q WHERE q.item_id=i.id AND q.status IN ('waiting','next','ready')),'next_available',(SELECT MAX(end_date) FROM loans l WHERE l.item_id=i.id AND l.status='active')) item FROM items i JOIN categories c ON c.id=i.category_id JOIN blocks b ON b.id=i.block_id JOIN users u ON u.id=i.owner_id WHERE i.owner_id=$1 AND i.moderation_status<>'deleted' ORDER BY i.created_at DESC").bind(owner_id).fetch_all(pool).await?;
    Ok(items
        .into_iter()
        .map(|r| {
            let raw: Value = r.get("item");
            crate::routes::catalog::public_item(
                &raw,
                None,
                vec![raw["category_name"].as_str().unwrap_or_default().to_owned()],
                None,
            )
        })
        .collect())
}
