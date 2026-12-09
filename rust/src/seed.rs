use std::{collections::HashMap, error::Error, io};

use bcrypt::hash;
use chrono::{DateTime, Duration, NaiveDate, SecondsFormat, Utc};
use serde_json::{json, Value};
use sqlx::PgPool;
use sqlx::{postgres::Postgres, types::Json, AssertSqlSafe, Transaction};

type SeedResult<T> = Result<T, Box<dyn Error + Send + Sync>>;

enum OwnedBindValue {
    Text(String),
    OptionalText(Option<String>),
    Integer(i32),
    Float(f64),
    Boolean(bool),
    Json(Value),
}

#[derive(Debug, PartialEq, Eq)]
pub struct SeedSummary {
    pub users: usize,
    pub items: usize,
}

fn seed_data() -> SeedResult<Value> {
    Ok(serde_json::from_str(include_str!("../seed-data.json"))?)
}

fn list<'a>(data: &'a Value, key: &str) -> SeedResult<&'a [Value]> {
    data.get(key)
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .ok_or_else(|| invalid_seed_data(format!("seed.{key} harus berupa array")))
}

fn required_string(row: &Value, key: &str) -> SeedResult<String> {
    row.get(key)
        .and_then(Value::as_str)
        .map(str::to_owned)
        .ok_or_else(|| invalid_seed_data(format!("field seed {key} harus berupa string")))
}

fn optional_string(row: &Value, key: &str) -> Option<String> {
    row.get(key).and_then(Value::as_str).map(str::to_owned)
}

fn integer(row: &Value, key: &str) -> SeedResult<i32> {
    row.get(key)
        .and_then(Value::as_i64)
        .and_then(|number| i32::try_from(number).ok())
        .ok_or_else(|| invalid_seed_data(format!("field seed {key} harus berupa integer")))
}

fn optional_integer(row: &Value, key: &str) -> Option<i32> {
    row.get(key)
        .and_then(Value::as_i64)
        .and_then(|number| i32::try_from(number).ok())
}

fn float(row: &Value, key: &str) -> SeedResult<f64> {
    row.get(key)
        .and_then(Value::as_f64)
        .ok_or_else(|| invalid_seed_data(format!("field seed {key} harus berupa angka")))
}

fn boolean(row: &Value, key: &str) -> bool {
    row.get(key).and_then(Value::as_bool).unwrap_or(false)
}

fn value(row: &Value, key: &str, fallback: Value) -> Value {
    row.get(key).cloned().unwrap_or(fallback)
}

fn invalid_seed_data(message: String) -> Box<dyn Error + Send + Sync> {
    Box::new(io::Error::new(io::ErrorKind::InvalidData, message))
}

fn text(value: impl Into<String>) -> OwnedBindValue {
    OwnedBindValue::Text(value.into())
}

fn optional_text(value: Option<String>) -> OwnedBindValue {
    OwnedBindValue::OptionalText(value)
}

fn json_value(value: Value) -> OwnedBindValue {
    OwnedBindValue::Json(value)
}

async fn insert(
    transaction: &mut Transaction<'_, Postgres>,
    table: &str,
    columns: &[&str],
    values: Vec<OwnedBindValue>,
) -> Result<(), sqlx::Error> {
    let column_list = columns.join(", ");
    let placeholders = (1..=columns.len())
        .map(|index| format!("${index}"))
        .collect::<Vec<_>>()
        .join(", ");
    let sql = format!("INSERT INTO {table} ({column_list}) VALUES ({placeholders})");
    let mut query = sqlx::query(AssertSqlSafe(sql));
    for bind in values {
        query = match bind {
            OwnedBindValue::Text(value) => query.bind(value),
            OwnedBindValue::OptionalText(value) => query.bind(value),
            OwnedBindValue::Integer(value) => query.bind(value),
            OwnedBindValue::Float(value) => query.bind(value),
            OwnedBindValue::Boolean(value) => query.bind(value),
            OwnedBindValue::Json(value) => query.bind(Json(value)),
        };
    }
    query.execute(&mut **transaction).await?;
    Ok(())
}

fn iso_timestamp(now: DateTime<Utc>, hours_ago: f64) -> String {
    (now - Duration::milliseconds((hours_ago * 3_600_000.0).round() as i64))
        .to_rfc3339_opts(SecondsFormat::Millis, true)
}

fn date_offset(today: NaiveDate, days: i32) -> SeedResult<String> {
    today
        .checked_add_signed(Duration::days(i64::from(days)))
        .map(|date| date.format("%Y-%m-%d").to_string())
        .ok_or_else(|| invalid_seed_data("offset tanggal seed di luar jangkauan".to_owned()))
}

fn js_encode_component(input: &str) -> String {
    let mut encoded = String::new();
    for byte in input.bytes() {
        if byte.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&byte) {
            encoded.push(char::from(byte));
        } else {
            encoded.push_str(&format!("%{byte:02X}"));
        }
    }
    encoded
}

async fn insert_catalog_categories(
    transaction: &mut Transaction<'_, Postgres>,
    data: &Value,
) -> SeedResult<()> {
    for category in list(data, "categories")? {
        let sql = "INSERT INTO categories (id, name, slug, parent_id, icon, sort_order) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING";
        sqlx::query(sql)
            .bind(required_string(category, "id")?)
            .bind(required_string(category, "name")?)
            .bind(required_string(category, "slug")?)
            .bind(optional_string(category, "parent_id"))
            .bind(optional_string(category, "icon"))
            .bind(optional_integer(category, "sort_order").unwrap_or(0))
            .execute(&mut **transaction)
            .await?;
    }
    Ok(())
}

pub async fn ensure_catalog_categories(pool: &PgPool) -> SeedResult<()> {
    let data = seed_data()?;
    let mut transaction = pool.begin().await?;
    insert_catalog_categories(&mut transaction, &data).await?;
    transaction.commit().await?;
    Ok(())
}

pub async fn seed_demo(pool: &PgPool, reset: bool) -> SeedResult<SeedSummary> {
    let data = seed_data()?;
    let mut transaction = pool.begin().await?;
    let existing_users: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM users")
        .fetch_one(&mut *transaction)
        .await?;
    if existing_users > 0 && !reset {
        return Err(invalid_seed_data(
            "database sudah berisi pengguna; gunakan seed --reset hanya jika memang ingin menghapus seluruh data".to_owned(),
        ));
    }

    if reset {
        const TABLES: [&str; 16] = [
            "password_resets",
            "contact_requests",
            "reports",
            "notifications",
            "queue_entries",
            "payment_transactions",
            "loans",
            "borrow_requests",
            "items",
            "actions",
            "audit_logs",
            "users",
            "categories",
            "block_edges",
            "blocks",
            "settings",
        ];
        for table in TABLES {
            let sql = format!("DELETE FROM {table}");
            sqlx::query(AssertSqlSafe(sql))
                .execute(&mut *transaction)
                .await?;
        }
    }

    let now = Utc::now();
    let today = now.date_naive();
    let password_hash = hash("demo1234", 10)?;

    for block in list(&data, "blocks")? {
        insert(
            &mut transaction,
            "blocks",
            &[
                "id",
                "name",
                "rt",
                "rw",
                "community",
                "description",
                "created_at",
            ],
            vec![
                text(required_string(block, "id")?),
                text(required_string(block, "name")?),
                optional_text(optional_string(block, "rt")),
                optional_text(optional_string(block, "rw")),
                optional_text(optional_string(block, "community")),
                optional_text(optional_string(block, "description")),
                text(iso_timestamp(now, 2000.0)),
            ],
        )
        .await?;
    }

    for edge in list(&data, "blockEdges")? {
        insert(
            &mut transaction,
            "block_edges",
            &["id", "from_block", "to_block", "meters"],
            vec![
                text(required_string(edge, "id")?),
                text(required_string(edge, "from")?),
                text(required_string(edge, "to")?),
                OwnedBindValue::Integer(integer(edge, "meters")?),
            ],
        )
        .await?;
    }

    for category in list(&data, "categories")? {
        insert(
            &mut transaction,
            "categories",
            &["id", "name", "slug", "parent_id", "icon", "sort_order"],
            vec![
                text(required_string(category, "id")?),
                text(required_string(category, "name")?),
                text(required_string(category, "slug")?),
                optional_text(optional_string(category, "parent_id")),
                optional_text(optional_string(category, "icon")),
                OwnedBindValue::Integer(optional_integer(category, "sort_order").unwrap_or(0)),
            ],
        )
        .await?;
    }

    for (index, user) in list(&data, "users")?.iter().enumerate() {
        insert(
            &mut transaction,
            "users",
            &[
                "id",
                "name",
                "email",
                "password_hash",
                "role",
                "block_id",
                "phone",
                "bio",
                "avatar_url",
                "rating",
                "review_count",
                "status",
                "created_at",
            ],
            vec![
                text(required_string(user, "id")?),
                text(required_string(user, "name")?),
                text(required_string(user, "email")?),
                text(password_hash.clone()),
                text(optional_string(user, "role").unwrap_or_else(|| "warga".to_owned())),
                optional_text(optional_string(user, "block_id")),
                optional_text(optional_string(user, "phone")),
                text(optional_string(user, "bio").unwrap_or_default()),
                OwnedBindValue::OptionalText(None),
                OwnedBindValue::Float(float(user, "rating")?),
                OwnedBindValue::Integer(integer(user, "review_count")?),
                text("active"),
                text(iso_timestamp(now, (3000 - index as i32 * 40) as f64)),
            ],
        )
        .await?;
    }

    let users = list(&data, "users")?;
    let blocks = list(&data, "blocks")?;
    let mut owner_blocks = HashMap::new();
    for user in users {
        owner_blocks.insert(
            required_string(user, "id")?,
            required_string(user, "block_id")?,
        );
    }
    let block_names: HashMap<String, String> = blocks
        .iter()
        .map(|block| {
            Ok((
                required_string(block, "id")?,
                required_string(block, "name")?,
            ))
        })
        .collect::<SeedResult<_>>()?;

    for item in list(&data, "items")? {
        let owner_id = required_string(item, "owner")?;
        let block_id = owner_blocks.get(&owner_id).ok_or_else(|| {
            invalid_seed_data(format!("pemilik barang {} tidak ditemukan", owner_id))
        })?;
        let block_name = block_names
            .get(block_id)
            .ok_or_else(|| invalid_seed_data(format!("blok {} tidak ditemukan", block_id)))?;
        let pickup_address = format!("Lokasi demo: {block_name}, Perumahan Sukamaju");
        let photos = value(item, "photos", json!([]));
        insert(
            &mut transaction,
            "items",
            &[
                "id",
                "owner_id",
                "category_id",
                "name",
                "description",
                "condition",
                "block_id",
                "pickup_address",
                "maps_url",
                "availability",
                "max_days",
                "rules",
                "deposit",
                "fee",
                "photos",
                "is_verified",
                "moderation_status",
                "borrow_count",
                "view_count",
                "created_at",
            ],
            vec![
                text(required_string(item, "id")?),
                text(owner_id),
                text(required_string(item, "category")?),
                text(required_string(item, "name")?),
                text(required_string(item, "description")?),
                text(required_string(item, "condition")?),
                text(block_id.clone()),
                text(pickup_address.clone()),
                text(format!(
                    "https://www.google.com/maps/search/?api=1&query={}",
                    js_encode_component(&pickup_address)
                )),
                text(required_string(item, "availability")?),
                OwnedBindValue::Integer(integer(item, "maxDays")?),
                text(optional_string(item, "rules").unwrap_or_default()),
                OwnedBindValue::Integer(integer(item, "deposit")?),
                OwnedBindValue::Integer(integer(item, "fee")?),
                json_value(photos),
                OwnedBindValue::Boolean(boolean(item, "verified")),
                text(optional_string(item, "moderation").unwrap_or_else(|| "active".to_owned())),
                OwnedBindValue::Integer(integer(item, "borrowCount")?),
                OwnedBindValue::Integer(integer(item, "viewCount")?),
                text(iso_timestamp(
                    now,
                    f64::from(integer(item, "daysAgo")?) * 24.0,
                )),
            ],
        )
        .await?;
    }

    for request in list(&data, "requests")? {
        let item_id = required_string(request, "item")?;
        let requested_item = list(&data, "items")?
            .iter()
            .find(|item| item.get("id").and_then(Value::as_str) == Some(item_id.as_str()))
            .ok_or_else(|| {
                invalid_seed_data(format!("barang permintaan {item_id} tidak ditemukan"))
            })?;
        let status = required_string(request, "status")?;
        let handover_status = if status != "approved" {
            "pending"
        } else if integer(requested_item, "fee")? > 0 {
            "awaiting_payment"
        } else {
            "ready_for_pickup"
        };
        let decided_offset = optional_integer(request, "decidedOffset")
            .unwrap_or(0)
            .abs();
        let handover_ready_at = (handover_status == "ready_for_pickup")
            .then(|| iso_timestamp(now, f64::from(decided_offset) * 24.0));
        let decided_at = optional_integer(request, "decidedOffset")
            .map(|offset| iso_timestamp(now, f64::from(offset.abs()) * 24.0));
        let ready_at =
            (status == "ready").then(|| now.to_rfc3339_opts(SecondsFormat::Millis, true));
        insert(
            &mut transaction,
            "borrow_requests",
            &[
                "id",
                "item_id",
                "borrower_id",
                "owner_id",
                "start_date",
                "end_date",
                "status",
                "handover_status",
                "handover_ready_at",
                "note",
                "rejection_reason",
                "requested_at",
                "decided_at",
                "ready_at",
                "loan_id",
            ],
            vec![
                text(required_string(request, "id")?),
                text(item_id),
                text(required_string(request, "borrower")?),
                text(required_string(request, "owner")?),
                text(date_offset(today, integer(request, "startOffset")?)?),
                text(date_offset(today, integer(request, "endOffset")?)?),
                text(status.clone()),
                text(handover_status),
                optional_text(handover_ready_at),
                text(optional_string(request, "note").unwrap_or_default()),
                text(optional_string(request, "rejectionReason").unwrap_or_default()),
                text(iso_timestamp(
                    now,
                    f64::from(
                        optional_integer(request, "requestedOffset")
                            .unwrap_or(0)
                            .abs(),
                    ) * 24.0,
                )),
                optional_text(decided_at),
                optional_text(ready_at),
                optional_text(optional_string(request, "loanId")),
            ],
        )
        .await?;
    }

    for loan in list(&data, "loans")? {
        let returned_at = optional_integer(loan, "returnedOffset")
            .map(|offset| date_offset(today, offset))
            .transpose()?;
        insert(
            &mut transaction,
            "loans",
            &[
                "id",
                "item_id",
                "owner_id",
                "borrower_id",
                "request_id",
                "start_date",
                "end_date",
                "returned_at",
                "status",
                "late_days",
                "created_at",
            ],
            vec![
                text(required_string(loan, "id")?),
                text(required_string(loan, "item")?),
                text(required_string(loan, "owner")?),
                text(required_string(loan, "borrower")?),
                optional_text(optional_string(loan, "request")),
                text(date_offset(today, integer(loan, "startOffset")?)?),
                text(date_offset(today, integer(loan, "endOffset")?)?),
                optional_text(returned_at),
                text(required_string(loan, "status")?),
                OwnedBindValue::Integer(integer(loan, "lateDays")?),
                text(iso_timestamp(
                    now,
                    f64::from(integer(loan, "startOffset")?.abs()) * 24.0,
                )),
            ],
        )
        .await?;
    }

    for entry in list(&data, "queueEntries")? {
        insert(
            &mut transaction,
            "queue_entries",
            &[
                "id",
                "item_id",
                "request_id",
                "user_id",
                "position",
                "status",
                "joined_at",
            ],
            vec![
                text(required_string(entry, "id")?),
                text(required_string(entry, "item")?),
                text(required_string(entry, "request")?),
                text(required_string(entry, "user")?),
                OwnedBindValue::Integer(integer(entry, "position")?),
                text(required_string(entry, "status")?),
                text(iso_timestamp(
                    now,
                    f64::from(integer(entry, "joinedOffset")?.abs() * 24 + 2),
                )),
            ],
        )
        .await?;
    }

    for notification in list(&data, "notifications")? {
        insert(
            &mut transaction,
            "notifications",
            &[
                "id",
                "user_id",
                "type",
                "title",
                "body",
                "link",
                "is_read",
                "created_at",
            ],
            vec![
                text(required_string(notification, "id")?),
                text(required_string(notification, "user")?),
                text(required_string(notification, "type")?),
                text(required_string(notification, "title")?),
                text(optional_string(notification, "body").unwrap_or_default()),
                optional_text(optional_string(notification, "link")),
                OwnedBindValue::Boolean(boolean(notification, "isRead")),
                text(iso_timestamp(
                    now,
                    f64::from(integer(notification, "hoursAgo")?),
                )),
            ],
        )
        .await?;
    }

    for action in list(&data, "actions")? {
        insert(
            &mut transaction,
            "actions",
            &[
                "id",
                "actor_id",
                "type",
                "description",
                "payload",
                "undoable",
                "undone",
                "created_at",
            ],
            vec![
                text(required_string(action, "id")?),
                text(required_string(action, "actor")?),
                text(required_string(action, "type")?),
                text(required_string(action, "description")?),
                json_value(value(action, "payload", json!({}))),
                OwnedBindValue::Boolean(true),
                OwnedBindValue::Boolean(boolean(action, "undone")),
                text(iso_timestamp(now, f64::from(integer(action, "hoursAgo")?))),
            ],
        )
        .await?;
    }

    for log in list(&data, "auditLogs")? {
        insert(
            &mut transaction,
            "audit_logs",
            &[
                "id",
                "actor_id",
                "action",
                "entity_type",
                "entity_id",
                "description",
                "metadata",
                "created_at",
            ],
            vec![
                text(required_string(log, "id")?),
                optional_text(optional_string(log, "actor")),
                text(required_string(log, "action")?),
                text(required_string(log, "entityType")?),
                optional_text(optional_string(log, "entityId")),
                text(required_string(log, "description")?),
                json_value(value(log, "metadata", json!({}))),
                text(iso_timestamp(now, f64::from(integer(log, "hoursAgo")?))),
            ],
        )
        .await?;
    }

    for contact in list(&data, "contactRequests")? {
        insert(
            &mut transaction,
            "contact_requests",
            &[
                "id",
                "item_id",
                "from_user",
                "to_user",
                "message",
                "status",
                "created_at",
                "decided_at",
            ],
            vec![
                text(required_string(contact, "id")?),
                text(required_string(contact, "item")?),
                text(required_string(contact, "from")?),
                text(required_string(contact, "to")?),
                text(optional_string(contact, "message").unwrap_or_default()),
                text(required_string(contact, "status")?),
                text(iso_timestamp(now, f64::from(integer(contact, "hoursAgo")?))),
                OwnedBindValue::OptionalText(None),
            ],
        )
        .await?;
    }

    for report in list(&data, "reports")? {
        let resolved_at = optional_integer(report, "resolvedHoursAgo")
            .map(|hours| iso_timestamp(now, f64::from(hours)));
        insert(
            &mut transaction,
            "reports",
            &[
                "id",
                "reporter_id",
                "target_type",
                "target_id",
                "reason",
                "details",
                "status",
                "created_at",
                "resolved_at",
            ],
            vec![
                text(required_string(report, "id")?),
                text(required_string(report, "reporter")?),
                text(required_string(report, "targetType")?),
                text(required_string(report, "targetId")?),
                text(required_string(report, "reason")?),
                text(optional_string(report, "details").unwrap_or_default()),
                text(required_string(report, "status")?),
                text(iso_timestamp(now, f64::from(integer(report, "hoursAgo")?))),
                optional_text(resolved_at),
            ],
        )
        .await?;
    }

    let settings = data
        .get("settings")
        .and_then(Value::as_object)
        .ok_or_else(|| invalid_seed_data("seed.settings harus berupa object".to_owned()))?;
    for (key, setting) in settings {
        let setting_value = if key == "updated_at" {
            Value::String(now.to_rfc3339_opts(SecondsFormat::Millis, true))
        } else {
            setting.clone()
        };
        sqlx::query("INSERT INTO settings (key, value) VALUES ($1, $2)")
            .bind(key)
            .bind(Json(setting_value))
            .execute(&mut *transaction)
            .await?;
    }

    insert_catalog_categories(&mut transaction, &data).await?;
    let summary = SeedSummary {
        users: users.len(),
        items: list(&data, "items")?.len(),
    };
    transaction.commit().await?;
    Ok(summary)
}
