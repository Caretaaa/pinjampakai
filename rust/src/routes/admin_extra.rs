use crate::{
    app::AppState,
    error::AppError,
    middleware::auth::{require_admin, unavailable_pool},
    services::{
        audit::{record_audit, AuditEntry},
        auth::User,
    },
    utils::{ids::new_id, validate},
};
use axum::{
    extract::{Extension, Path, State},
    middleware,
    routing::{get, patch},
    Json, Router,
};
use serde_json::{json, Value};
use sqlx::{PgPool, Row};

fn pool(s: &AppState) -> Result<&PgPool, AppError> {
    s.pool.as_ref().ok_or_else(unavailable_pool)
}
fn actor(u: Option<User>) -> Result<User, AppError> {
    u.ok_or_else(|| AppError::unauthorized("Silakan masuk sebagai admin."))
}
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/categories", get(categories).post(create_category))
        .route(
            "/categories/{id}",
            patch(update_category).delete(delete_category),
        )
        .route("/blocks", get(blocks).post(create_block))
        .route("/blocks/{id}", patch(update_block).delete(delete_block))
        .route("/edges", get(edges).post(create_edge))
        .route("/edges/{id}", axum::routing::delete(delete_edge))
        .route("/settings", get(settings).patch(update_settings))
        .route("/late", get(late))
        .route_layer(middleware::from_fn(require_admin))
}
async fn categories(State(s): State<AppState>) -> Result<Json<Value>, AppError> {
    let rows=sqlx::query("SELECT c.*,COUNT(i.id)::int item_count,COUNT(i.id) FILTER(WHERE i.availability='available')::int available_count FROM categories c LEFT JOIN items i ON i.category_id=c.id AND i.moderation_status='active' GROUP BY c.id ORDER BY c.sort_order,c.name").fetch_all(pool(&s)?).await?;
    let flat=rows.into_iter().map(|r|json!({"id":r.get::<String,_>("id"),"name":r.get::<String,_>("name"),"slug":r.get::<String,_>("slug"),"parent_id":r.get::<Option<String>,_>("parent_id"),"icon":r.get::<String,_>("icon"),"sort_order":r.get::<i32,_>("sort_order"),"item_count":r.get::<i32,_>("item_count"),"available_count":r.get::<i32,_>("available_count")})).collect::<Vec<_>>();
    Ok(Json(json!({"categories":flat,"flat":flat})))
}
async fn create_category(
    State(s): State<AppState>,
    Extension(u): Extension<Option<User>>,
    Json(v): Json<Value>,
) -> Result<(axum::http::StatusCode, Json<Value>), AppError> {
    let a = actor(u)?;
    let name = validate::text(v.get("name"), "Nama kategori", 2, 50, true)?;
    let slug = v
        .get("slug")
        .and_then(Value::as_str)
        .map(str::to_owned)
        .unwrap_or_else(|| {
            name.to_ascii_lowercase()
                .chars()
                .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
                .collect()
        });
    let slug = slug.trim_matches('-').to_owned();
    let id = new_id("cat")?;
    let parent = v.get("parent_id").and_then(Value::as_str);
    let icon = v.get("icon").and_then(Value::as_str).unwrap_or("box");
    let order = validate::integer(v.get("sort_order"), "Urutan", 0, 999, false, 0)? as i32;
    sqlx::query(
        "INSERT INTO categories(id,name,slug,parent_id,icon,sort_order) VALUES($1,$2,$3,$4,$5,$6)",
    )
    .bind(&id)
    .bind(&name)
    .bind(&slug)
    .bind(parent)
    .bind(icon)
    .bind(order)
    .execute(pool(&s)?)
    .await?;
    audit(pool(&s)?, &a, "category.create", "category", &id, &name).await?;
    Ok((
        axum::http::StatusCode::CREATED,
        Json(
            json!({"category":{"id":id,"name":name,"slug":slug,"parent_id":parent,"icon":icon,"sort_order":order}}),
        ),
    ))
}
async fn update_category(
    State(s): State<AppState>,
    Path(id): Path<String>,
    Extension(u): Extension<Option<User>>,
    Json(v): Json<Value>,
) -> Result<Json<Value>, AppError> {
    let a = actor(u)?;
    let r = sqlx::query("SELECT * FROM categories WHERE id=$1")
        .bind(&id)
        .fetch_optional(pool(&s)?)
        .await?
        .ok_or_else(|| AppError::not_found("Kategori tidak ditemukan."))?;
    let name = if v.get("name").is_some() {
        validate::text(v.get("name"), "Nama kategori", 2, 50, true)?
    } else {
        r.get("name")
    };
    let parent = v
        .get("parent_id")
        .and_then(Value::as_str)
        .map(str::to_owned)
        .or_else(|| r.get("parent_id"));
    if parent.as_deref() == Some(id.as_str()) {
        return Err(AppError::validation(
            "Kategori tidak bisa menjadi induk dirinya sendiri.",
            json!({"field":"parent_id"}),
        ));
    }
    let icon = v.get("icon").and_then(Value::as_str).unwrap_or("box");
    let order = validate::integer(
        v.get("sort_order"),
        "Urutan",
        0,
        999,
        false,
        r.get::<i32, _>("sort_order") as i64,
    )? as i32;
    sqlx::query("UPDATE categories SET name=$1,parent_id=$2,icon=$3,sort_order=$4 WHERE id=$5")
        .bind(&name)
        .bind(&parent)
        .bind(icon)
        .bind(order)
        .bind(&id)
        .execute(pool(&s)?)
        .await?;
    audit(pool(&s)?, &a, "category.update", "category", &id, &name).await?;
    Ok(Json(
        json!({"category":{"id":id,"name":name,"parent_id":parent,"icon":icon,"sort_order":order}}),
    ))
}
async fn delete_category(
    State(s): State<AppState>,
    Path(id): Path<String>,
    Extension(u): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    let a = actor(u)?;
    let n=sqlx::query("DELETE FROM categories c WHERE c.id=$1 AND NOT EXISTS(SELECT 1 FROM items WHERE category_id=c.id) AND NOT EXISTS(SELECT 1 FROM categories WHERE parent_id=c.id)").bind(&id).execute(pool(&s)?).await?.rows_affected();
    if n == 0 {
        return Err(AppError::conflict(
            "Kategori tidak ditemukan atau masih dipakai.",
        ));
    }
    audit(
        pool(&s)?,
        &a,
        "category.delete",
        "category",
        &id,
        "Kategori dihapus",
    )
    .await?;
    Ok(Json(json!({"id":id})))
}
async fn blocks(State(s): State<AppState>) -> Result<Json<Value>, AppError> {
    let rows=sqlx::query("SELECT b.*,(SELECT COUNT(*) FROM users u WHERE u.block_id=b.id AND u.status='active') member_count,(SELECT COUNT(*) FROM items i WHERE i.block_id=b.id AND i.moderation_status<>'deleted') item_count FROM blocks b ORDER BY b.name").fetch_all(pool(&s)?).await?;
    Ok(Json(
        json!({"blocks":rows.into_iter().map(|r|json!({"id":r.get::<String,_>("id"),"name":r.get::<String,_>("name"),"rt":r.get::<Option<String>,_>("rt"),"rw":r.get::<Option<String>,_>("rw"),"community":r.get::<String,_>("community"),"description":r.get::<String,_>("description"),"member_count":r.get::<i64,_>("member_count"),"item_count":r.get::<i64,_>("item_count")})).collect::<Vec<_>>()}),
    ))
}
async fn create_block(
    State(s): State<AppState>,
    Extension(u): Extension<Option<User>>,
    Json(v): Json<Value>,
) -> Result<(axum::http::StatusCode, Json<Value>), AppError> {
    let a = actor(u)?;
    let name = validate::text(v.get("name"), "Nama blok", 3, 60, true)?;
    let id = new_id("blk")?;
    sqlx::query("INSERT INTO blocks(id,name,rt,rw,community,description,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)").bind(&id).bind(&name).bind(v["rt"].as_str()).bind(v["rw"].as_str()).bind("Perumahan Sukamaju").bind(v["description"].as_str().unwrap_or_default()).bind(crate::services::auth::now_iso()).execute(pool(&s)?).await?;
    audit(pool(&s)?, &a, "block.create", "block", &id, &name).await?;
    Ok((
        axum::http::StatusCode::CREATED,
        Json(json!({"block":{"id":id,"name":name}})),
    ))
}
async fn update_block(
    State(s): State<AppState>,
    Path(id): Path<String>,
    Extension(u): Extension<Option<User>>,
    Json(v): Json<Value>,
) -> Result<Json<Value>, AppError> {
    let a = actor(u)?;
    let name = validate::text(v.get("name"), "Nama blok", 3, 60, true)?;
    let d = v["description"].as_str().unwrap_or_default();
    let n = sqlx::query("UPDATE blocks SET name=$1,description=$2 WHERE id=$3")
        .bind(&name)
        .bind(d)
        .bind(&id)
        .execute(pool(&s)?)
        .await?
        .rows_affected();
    if n == 0 {
        return Err(AppError::not_found("Blok tidak ditemukan."));
    }
    audit(pool(&s)?, &a, "block.update", "block", &id, &name).await?;
    Ok(Json(json!({"block":{"id":id,"name":name,"description":d}})))
}
async fn delete_block(
    State(s): State<AppState>,
    Path(id): Path<String>,
    Extension(u): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    let a = actor(u)?;
    let n=sqlx::query("DELETE FROM blocks b WHERE b.id=$1 AND NOT EXISTS(SELECT 1 FROM users WHERE block_id=b.id) AND NOT EXISTS(SELECT 1 FROM items WHERE block_id=b.id) AND NOT EXISTS(SELECT 1 FROM block_edges WHERE from_block=b.id OR to_block=b.id)").bind(&id).execute(pool(&s)?).await?.rows_affected();
    if n == 0 {
        return Err(AppError::conflict(
            "Blok tidak ditemukan atau masih dipakai.",
        ));
    }
    audit(pool(&s)?, &a, "block.delete", "block", &id, "Blok dihapus").await?;
    Ok(Json(json!({"id":id})))
}
async fn edges(State(s): State<AppState>) -> Result<Json<Value>, AppError> {
    let rows=sqlx::query("SELECT e.*,f.name from_name,t.name to_name FROM block_edges e JOIN blocks f ON f.id=e.from_block JOIN blocks t ON t.id=e.to_block ORDER BY e.from_block,e.to_block").fetch_all(pool(&s)?).await?;
    Ok(Json(
        json!({"edges":rows.into_iter().map(|r|json!({"id":r.get::<String,_>("id"),"from_block":r.get::<String,_>("from_block"),"to_block":r.get::<String,_>("to_block"),"meters":r.get::<i32,_>("meters"),"from_name":r.get::<String,_>("from_name"),"to_name":r.get::<String,_>("to_name")})).collect::<Vec<_>>()}),
    ))
}
async fn create_edge(
    State(s): State<AppState>,
    Extension(u): Extension<Option<User>>,
    Json(v): Json<Value>,
) -> Result<(axum::http::StatusCode, Json<Value>), AppError> {
    let a = actor(u)?;
    let from = validate::text(v.get("from_block"), "Blok asal", 2, 40, true)?;
    let to = validate::text(v.get("to_block"), "Blok tujuan", 2, 40, true)?;
    if from == to {
        return Err(AppError::validation(
            "Blok asal dan tujuan tidak boleh sama.",
            json!({"field":"to_block"}),
        ));
    }
    let meters = validate::integer(v.get("meters"), "Jarak", 10, 10000, true, 0)? as i32;
    let id = new_id("edg")?;
    sqlx::query("INSERT INTO block_edges(id,from_block,to_block,meters) VALUES($1,$2,$3,$4)")
        .bind(&id)
        .bind(&from)
        .bind(&to)
        .bind(meters)
        .execute(pool(&s)?)
        .await?;
    audit(
        pool(&s)?,
        &a,
        "edge.create",
        "block_edge",
        &id,
        "Jalur ditambahkan",
    )
    .await?;
    Ok((
        axum::http::StatusCode::CREATED,
        Json(json!({"edge":{"id":id,"from_block":from,"to_block":to,"meters":meters}})),
    ))
}
async fn delete_edge(
    State(s): State<AppState>,
    Path(id): Path<String>,
    Extension(u): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    let a = actor(u)?;
    let n = sqlx::query("DELETE FROM block_edges WHERE id=$1")
        .bind(&id)
        .execute(pool(&s)?)
        .await?
        .rows_affected();
    if n == 0 {
        return Err(AppError::not_found("Jalur tidak ditemukan."));
    }
    audit(
        pool(&s)?,
        &a,
        "edge.delete",
        "block_edge",
        &id,
        "Jalur dihapus",
    )
    .await?;
    Ok(Json(json!({"id":id})))
}
async fn settings(State(s): State<AppState>) -> Result<Json<Value>, AppError> {
    let rows = sqlx::query("SELECT key,value FROM settings")
        .fetch_all(pool(&s)?)
        .await?;
    let mut out = serde_json::Map::new();
    for r in rows {
        out.insert(
            r.get::<String, _>("key"),
            r.get::<sqlx::types::Json<Value>, _>("value").0,
        );
    }
    Ok(Json(json!({"settings":Value::Object(out)})))
}
async fn update_settings(
    State(s): State<AppState>,
    Extension(u): Extension<Option<User>>,
    Json(v): Json<Value>,
) -> Result<Json<Value>, AppError> {
    let a = actor(u)?;
    let mut tx = pool(&s)?.begin().await?;
    for key in [
        "community_name",
        "city",
        "address",
        "default_max_days",
        "late_return_notice_days",
        "allow_queue",
        "require_admin_verification",
        "contact_policy",
    ] {
        if let Some(value) = v.get(key) {
            let value = if key == "contact_policy" {
                json!(validate::one_of(
                    value,
                    "Kebijakan kontak",
                    &["on_approval", "always", "never"]
                )?)
            } else {
                value.clone()
            };
            sqlx::query("INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value").bind(key).bind(sqlx::types::Json(value)).execute(&mut *tx).await?;
        }
    }
    record_audit(
        &mut *tx,
        AuditEntry {
            actor_id: Some(&a.id),
            action: "settings.update",
            entity_type: "settings",
            entity_id: Some("community"),
            description: "Pengaturan komunitas diperbarui",
            metadata: v,
        },
    )
    .await?;
    tx.commit().await?;
    settings(State(s)).await
}
async fn late(State(s): State<AppState>) -> Result<Json<Value>, AppError> {
    let active=sqlx::query("SELECT to_jsonb(l)||jsonb_build_object('item_name',i.name,'owner_name',ou.name,'borrower_name',bu.name,'borrower_phone',bu.phone) AS row FROM loans l JOIN items i ON i.id=l.item_id JOIN users ou ON ou.id=l.owner_id JOIN users bu ON bu.id=l.borrower_id WHERE l.status='active' AND l.end_date<CURRENT_DATE::text ORDER BY l.end_date").fetch_all(pool(&s)?).await?;
    let returned=sqlx::query("SELECT to_jsonb(l)||jsonb_build_object('item_name',i.name,'borrower_name',bu.name) AS row FROM loans l JOIN items i ON i.id=l.item_id JOIN users bu ON bu.id=l.borrower_id WHERE l.status='returned' AND l.late_days>0 ORDER BY l.returned_at DESC LIMIT 20").fetch_all(pool(&s)?).await?;
    Ok(Json(
        json!({"active":active.into_iter().map(|r|r.get::<sqlx::types::Json<Value>,_>("row").0).collect::<Vec<_>>(),"returned":returned.into_iter().map(|r|r.get::<sqlx::types::Json<Value>,_>("row").0).collect::<Vec<_>>()}),
    ))
}
async fn audit(
    pool: &PgPool,
    a: &User,
    action: &str,
    kind: &str,
    id: &str,
    description: &str,
) -> Result<(), AppError> {
    record_audit(
        pool,
        AuditEntry {
            actor_id: Some(&a.id),
            action,
            entity_type: kind,
            entity_id: Some(id),
            description,
            metadata: json!({}),
        },
    )
    .await
}
