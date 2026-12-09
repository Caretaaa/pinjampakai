use crate::utils::validate;
use crate::{
    app::AppState,
    error::AppError,
    middleware::auth::{require_admin, unavailable_pool},
    services::{
        audit::{record_audit, AuditEntry},
        auth::User,
    },
};
use axum::{
    extract::{Extension, Path, Query, State},
    middleware,
    routing::{get, patch, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::{AssertSqlSafe, PgPool, Row};

#[derive(Deserialize)]
struct List {
    q: Option<String>,
    status: Option<String>,
    role: Option<String>,
    limit: Option<i64>,
    offset: Option<i64>,
}
fn pool(s: &AppState) -> Result<&PgPool, AppError> {
    s.pool.as_ref().ok_or_else(unavailable_pool)
}
fn actor(u: Option<User>) -> Result<User, AppError> {
    u.ok_or_else(|| AppError::unauthorized("Silakan masuk sebagai admin."))
}
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/overview", get(overview))
        .route("/users", get(users))
        .route("/users/{id}", patch(update_user))
        .route("/items", get(items))
        .route("/items/{id}", axum::routing::delete(delete_item))
        .route("/items/{id}/moderate", post(moderate))
        .route("/reports", get(reports))
        .route("/reports/{id}", patch(resolve_report))
        .route("/logs", get(logs))
        .route("/undo", post(admin_undo))
        .route_layer(middleware::from_fn(require_admin))
}
async fn overview(State(s): State<AppState>) -> Result<Json<Value>, AppError> {
    let r=sqlx::query("SELECT (SELECT COUNT(*) FROM users WHERE status='active') users,(SELECT COUNT(*) FROM items WHERE moderation_status<>'deleted') items,(SELECT COUNT(*) FROM loans) loans,(SELECT COUNT(*) FROM items WHERE availability='available' AND moderation_status='active') available,(SELECT COUNT(*) FROM items WHERE availability='borrowed' AND moderation_status='active') borrowed,(SELECT COUNT(*) FROM items WHERE moderation_status='pending') pending_items,(SELECT COUNT(*) FROM reports WHERE status='open') open_reports,(SELECT COUNT(*) FROM loans WHERE status='active') active_loans,(SELECT COUNT(*) FROM loans WHERE status='active' AND end_date<CURRENT_DATE::text) late_loans").fetch_one(pool(&s)?).await?;
    Ok(Json(
        json!({"stats":{"users":r.get::<i64,_>("users"),"items":r.get::<i64,_>("items"),"loans":r.get::<i64,_>("loans"),"available":r.get::<i64,_>("available"),"borrowed":r.get::<i64,_>("borrowed"),"pending_items":r.get::<i64,_>("pending_items"),"open_reports":r.get::<i64,_>("open_reports"),"active_loans":r.get::<i64,_>("active_loans"),"late_loans":r.get::<i64,_>("late_loans")},"growth":[],"recent_logs":[],"pending_items_list":[],"late_loans_list":[],"open_reports_list":[]}),
    ))
}
async fn users(State(s): State<AppState>, Query(q): Query<List>) -> Result<Json<Value>, AppError> {
    let mut sql="SELECT u.id,u.name,u.email,u.role,u.status,u.block_id,u.rating,u.review_count,u.created_at,b.name block_name,(SELECT COUNT(*) FROM items i WHERE i.owner_id=u.id AND i.moderation_status<>'deleted') item_count,(SELECT COUNT(*) FROM loans l WHERE l.borrower_id=u.id) borrow_count FROM users u LEFT JOIN blocks b ON b.id=u.block_id WHERE 1=1".to_owned();
    if q.q.as_ref().is_some_and(|x| !x.trim().is_empty()) {
        sql.push_str(" AND (u.name ILIKE '%'||$1||'%' OR u.email ILIKE '%'||$1||'%')");
    }
    if q.role.is_some() {
        sql.push_str(if q.q.is_some() {
            " AND u.role=$2"
        } else {
            " AND u.role=$1"
        });
    }
    if q.status.is_some() {
        let n = 1 + usize::from(q.q.is_some()) + usize::from(q.role.is_some());
        sql.push_str(&format!(" AND u.status=${n}"));
    }
    sql.push_str(" ORDER BY u.created_at DESC LIMIT 200");
    let mut query = sqlx::query(AssertSqlSafe(sql.as_str()));
    if let Some(x) = q.q {
        query = query.bind(x);
    }
    if let Some(x) = q.role {
        query = query.bind(x);
    }
    if let Some(x) = q.status {
        query = query.bind(x);
    }
    let rows = query.fetch_all(pool(&s)?).await?;
    Ok(Json(
        json!({"users":rows.into_iter().map(|r|json!({"id":r.get::<String,_>("id"),"name":r.get::<String,_>("name"),"email":r.get::<String,_>("email"),"role":r.get::<String,_>("role"),"status":r.get::<String,_>("status"),"block_id":r.get::<Option<String>,_>("block_id"),"rating":r.get::<f64,_>("rating"),"review_count":r.get::<i32,_>("review_count"),"created_at":r.get::<String,_>("created_at"),"block_name":r.get::<Option<String>,_>("block_name"),"item_count":r.get::<i64,_>("item_count"),"borrow_count":r.get::<i64,_>("borrow_count")})).collect::<Vec<_>>()}),
    ))
}
async fn update_user(
    State(s): State<AppState>,
    Path(id): Path<String>,
    Extension(u): Extension<Option<User>>,
    Json(v): Json<Value>,
) -> Result<Json<Value>, AppError> {
    let actor = actor(u)?;
    let pool = pool(&s)?;
    let role = if v.get("role").is_some() {
        validate::one_of(&v["role"], "Role", &["warga", "admin"])?
    } else {
        sqlx::query_scalar("SELECT role FROM users WHERE id=$1")
            .bind(&id)
            .fetch_optional(pool)
            .await?
            .ok_or_else(|| AppError::not_found("Pengguna tidak ditemukan."))?
    };
    let status = if v.get("status").is_some() {
        validate::one_of(&v["status"], "Status", &["active", "suspended"])?
    } else {
        sqlx::query_scalar("SELECT status FROM users WHERE id=$1")
            .bind(&id)
            .fetch_one(pool)
            .await?
    };
    if actor.id == id && (role != actor.role || status != "active") {
        return Err(AppError::conflict(
            "Admin tidak dapat mengubah peran atau status akunnya sendiri.",
        ));
    }
    sqlx::query("UPDATE users SET role=$1,status=$2 WHERE id=$3")
        .bind(&role)
        .bind(&status)
        .bind(&id)
        .execute(pool)
        .await?;
    record_audit(
        pool,
        AuditEntry {
            actor_id: Some(&actor.id),
            action: "admin.user.update",
            entity_type: "user",
            entity_id: Some(&id),
            description: &format!("{} memperbarui akun pengguna", actor.name),
            metadata: json!({"role":role,"status":status}),
        },
    )
    .await?;
    Ok(Json(json!({"id":id,"role":role,"status":status})))
}
async fn items(State(s): State<AppState>, Query(q): Query<List>) -> Result<Json<Value>, AppError> {
    let pool = pool(&s)?;
    let rows = if let Some(term) = q.q {
        sqlx::query("SELECT to_jsonb(i)||jsonb_build_object('owner_name',u.name,'block_name',b.name,'category_name',c.name) item FROM items i JOIN users u ON u.id=i.owner_id LEFT JOIN blocks b ON b.id=i.block_id LEFT JOIN categories c ON c.id=i.category_id WHERE ($1='' OR i.moderation_status=$1) AND i.name ILIKE '%'||$2||'%' ORDER BY i.created_at DESC LIMIT 200").bind(q.status.unwrap_or_default()).bind(term).fetch_all(pool).await?
    } else {
        sqlx::query("SELECT to_jsonb(i)||jsonb_build_object('owner_name',u.name,'block_name',b.name,'category_name',c.name) item FROM items i JOIN users u ON u.id=i.owner_id LEFT JOIN blocks b ON b.id=i.block_id LEFT JOIN categories c ON c.id=i.category_id WHERE ($1='' OR i.moderation_status=$1) ORDER BY i.created_at DESC LIMIT 200").bind(q.status.unwrap_or_default()).fetch_all(pool).await?
    };
    Ok(Json(
        json!({"items":rows.into_iter().map(|r|r.get::<sqlx::types::Json<Value>,_>("item").0).collect::<Vec<_>>()}),
    ))
}
async fn delete_item(
    State(s): State<AppState>,
    Path(id): Path<String>,
    Extension(u): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    let actor = actor(u)?;
    crate::services::items::delete(pool(&s)?, &id, &actor).await?;
    Ok(Json(json!({"ok":true})))
}
async fn admin_undo(
    State(s): State<AppState>,
    Extension(u): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    let a = actor(u)?;
    Ok(Json(crate::services::undo::apply(pool(&s)?, &a).await?))
}
async fn moderate(
    State(s): State<AppState>,
    Path(id): Path<String>,
    Extension(u): Extension<Option<User>>,
    Json(v): Json<Value>,
) -> Result<Json<Value>, AppError> {
    let actor = actor(u)?;
    let action = validate::one_of(&v["action"], "Aksi", &["approve", "reject"])?;
    let status = if action == "approve" {
        "active"
    } else {
        "rejected"
    };
    let result =
        sqlx::query("UPDATE items SET moderation_status=$1 WHERE id=$2 RETURNING name,owner_id")
            .bind(status)
            .bind(&id)
            .fetch_optional(pool(&s)?)
            .await?
            .ok_or_else(|| AppError::not_found("Barang tidak ditemukan."))?;
    record_audit(
        pool(&s)?,
        AuditEntry {
            actor_id: Some(&actor.id),
            action: "admin.item.moderate",
            entity_type: "item",
            entity_id: Some(&id),
            description: &format!(
                "{} memoderasi barang {}",
                actor.name,
                result.get::<String, _>("name")
            ),
            metadata: json!({"status":status}),
        },
    )
    .await?;
    Ok(Json(json!({"id":id,"moderation_status":status})))
}
async fn reports(
    State(s): State<AppState>,
    Query(q): Query<List>,
) -> Result<Json<Value>, AppError> {
    let rows=sqlx::query("SELECT r.*,u.name reporter_name,i.name item_name FROM reports r JOIN users u ON u.id=r.reporter_id LEFT JOIN items i ON r.target_type='item' AND i.id=r.target_id WHERE ($1='' OR r.status=$1) ORDER BY r.created_at DESC LIMIT 200").bind(q.status.unwrap_or_default()).fetch_all(pool(&s)?).await?;
    Ok(Json(
        json!({"reports":rows.into_iter().map(|r|json!({"id":r.get::<String,_>("id"),"reporter_id":r.get::<String,_>("reporter_id"),"reporter_name":r.get::<String,_>("reporter_name"),"target_type":r.get::<String,_>("target_type"),"target_id":r.get::<String,_>("target_id"),"item_name":r.get::<Option<String>,_>("item_name"),"reason":r.get::<String,_>("reason"),"details":r.get::<String,_>("details"),"status":r.get::<String,_>("status"),"created_at":r.get::<String,_>("created_at"),"resolved_at":r.get::<Option<String>,_>("resolved_at")})).collect::<Vec<_>>()}),
    ))
}
async fn resolve_report(
    State(s): State<AppState>,
    Path(id): Path<String>,
    Extension(u): Extension<Option<User>>,
    Json(v): Json<Value>,
) -> Result<Json<Value>, AppError> {
    let actor = actor(u)?;
    let status = validate::one_of(&v["status"], "Status", &["resolved", "dismissed"])?;
    let now = crate::services::auth::now_iso();
    let n = sqlx::query("UPDATE reports SET status=$1,resolved_at=$2 WHERE id=$3")
        .bind(&status)
        .bind(now)
        .bind(&id)
        .execute(pool(&s)?)
        .await?
        .rows_affected();
    if n == 0 {
        return Err(AppError::not_found("Laporan tidak ditemukan."));
    }
    record_audit(
        pool(&s)?,
        AuditEntry {
            actor_id: Some(&actor.id),
            action: "admin.report.resolve",
            entity_type: "report",
            entity_id: Some(&id),
            description: &format!("{} menyelesaikan laporan", actor.name),
            metadata: json!({"status":status}),
        },
    )
    .await?;
    Ok(Json(json!({"id":id,"status":status})))
}
async fn logs(State(s): State<AppState>, Query(q): Query<List>) -> Result<Json<Value>, AppError> {
    let limit = q.limit.unwrap_or(100).clamp(1, 500);
    let offset = q.offset.unwrap_or(0).max(0);
    let rows=sqlx::query("SELECT a.*,u.name actor_name FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.created_at DESC LIMIT $1 OFFSET $2").bind(limit).bind(offset).fetch_all(pool(&s)?).await?;
    Ok(Json(
        json!({"logs":rows.into_iter().map(|r|json!({"id":r.get::<String,_>("id"),"actor_id":r.get::<Option<String>,_>("actor_id"),"actor_name":r.get::<Option<String>,_>("actor_name"),"action":r.get::<String,_>("action"),"entity_type":r.get::<String,_>("entity_type"),"entity_id":r.get::<Option<String>,_>("entity_id"),"description":r.get::<String,_>("description"),"metadata":r.get::<sqlx::types::Json<Value>,_>("metadata").0,"created_at":r.get::<String,_>("created_at")})).collect::<Vec<_>>()}),
    ))
}
