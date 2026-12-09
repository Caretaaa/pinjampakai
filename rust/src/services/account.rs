use serde_json::{json, Value};
use sqlx::{PgPool, Row};

use crate::{
    error::AppError,
    services::{auth::User, notifications::Notification},
    utils::{ids::new_id, validate},
};

pub async fn notifications(
    pool: &PgPool,
    user: &User,
    limit: Option<i64>,
) -> Result<Value, AppError> {
    let limit = limit.unwrap_or(30).clamp(1, 100);
    let rows = sqlx::query(
        "SELECT * FROM notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT $2",
    )
    .bind(&user.id)
    .bind(limit)
    .fetch_all(pool)
    .await?;
    let unread: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM notifications WHERE user_id=$1 AND is_read=FALSE")
            .bind(&user.id)
            .fetch_one(pool)
            .await?;
    Ok(
        json!({"notifications": rows.into_iter().map(|r|json!({"id":r.get::<String,_>("id"),"user_id":r.get::<String,_>("user_id"),"type":r.get::<String,_>("type"),"title":r.get::<String,_>("title"),"body":r.get::<String,_>("body"),"link":r.get::<Option<String>,_>("link"),"is_read":r.get::<bool,_>("is_read"),"created_at":r.get::<String,_>("created_at")})).collect::<Vec<_>>(),"unread":unread}),
    )
}

pub async fn read_notification(
    pool: &PgPool,
    user: &User,
    id: Option<&str>,
) -> Result<Value, AppError> {
    let mut tx = pool.begin().await?;
    if let Some(id) = id {
        let result =
            sqlx::query("UPDATE notifications SET is_read=TRUE WHERE id=$1 AND user_id=$2")
                .bind(id)
                .bind(&user.id)
                .execute(&mut *tx)
                .await?;
        if result.rows_affected() == 0 {
            return Err(AppError::not_found("Notifikasi tidak ditemukan."));
        }
    } else {
        sqlx::query("UPDATE notifications SET is_read=TRUE WHERE user_id=$1")
            .bind(&user.id)
            .execute(&mut *tx)
            .await?;
    }
    let unread: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM notifications WHERE user_id=$1 AND is_read=FALSE")
            .bind(&user.id)
            .fetch_one(&mut *tx)
            .await?;
    tx.commit().await?;
    Ok(json!({"ok":true,"unread":unread}))
}

pub async fn contacts(pool: &PgPool, user: &User) -> Result<Value, AppError> {
    let rows=sqlx::query("SELECT c.*,i.name item_name,i.photos item_photos,fu.name from_name,fu.phone from_phone,tu.name to_name,tu.phone to_phone,fb.name from_block,tb.name to_block FROM contact_requests c JOIN items i ON i.id=c.item_id JOIN users fu ON fu.id=c.from_user JOIN users tu ON tu.id=c.to_user LEFT JOIN blocks fb ON fb.id=fu.block_id LEFT JOIN blocks tb ON tb.id=tu.block_id WHERE c.from_user=$1 OR c.to_user=$1 ORDER BY c.created_at DESC")
        .bind(&user.id).fetch_all(pool).await?;
    let contacts=rows.into_iter().map(|r|{let incoming=r.get::<String,_>("to_user")==user.id;let accepted=r.get::<String,_>("status")=="accepted";let photos:Value=r.get("item_photos");json!({"id":r.get::<String,_>("id"),"direction":if incoming{"incoming"}else{"outgoing"},"status":r.get::<String,_>("status"),"message":r.get::<String,_>("message"),"created_at":r.get::<String,_>("created_at"),"decided_at":r.get::<Option<String>,_>("decided_at"),"item":{"id":r.get::<String,_>("item_id"),"name":r.get::<String,_>("item_name"),"photos":photos},"counterpart":{"name":if incoming{r.get::<String,_>("from_name")}else{r.get::<String,_>("to_name")},"block_name":if incoming{r.get::<Option<String>,_>("from_block")}else{r.get::<Option<String>,_>("to_block")}},"shared_phone":if accepted{if incoming{r.get::<Option<String>,_>("from_phone")}else{r.get::<Option<String>,_>("to_phone")}}else{None}})}).collect::<Vec<_>>();
    Ok(json!({"contacts":contacts}))
}

pub async fn respond_contact(
    pool: &PgPool,
    user: &User,
    id: &str,
    status: &str,
) -> Result<Value, AppError> {
    validate::one_of(&json!(status), "Status", &["accepted", "declined"])?;
    let mut tx = pool.begin().await?;
    let row=sqlx::query("SELECT c.*,i.name item_name FROM contact_requests c JOIN items i ON i.id=c.item_id WHERE c.id=$1 FOR UPDATE OF c").bind(id).fetch_optional(&mut *tx).await?.ok_or_else(||AppError::not_found("Permintaan kontak tidak ditemukan."))?;
    if row.get::<String, _>("to_user") != user.id {
        return Err(AppError::forbidden(
            "Hanya pemilik barang yang dapat menjawab permintaan ini.",
        ));
    }
    if row.get::<String, _>("status") != "pending" {
        return Err(AppError::conflict("Permintaan kontak ini sudah dijawab."));
    }
    let now = crate::services::auth::now_iso();
    sqlx::query("UPDATE contact_requests SET status=$1,decided_at=$2 WHERE id=$3")
        .bind(status)
        .bind(&now)
        .bind(id)
        .execute(&mut *tx)
        .await?;
    let from: String = row.get("from_user");
    let name: String = sqlx::query_scalar("SELECT name FROM users WHERE id=$1")
        .bind(&user.id)
        .fetch_one(&mut *tx)
        .await?;
    let phone: Option<String> = sqlx::query_scalar("SELECT phone FROM users WHERE id=$1")
        .bind(&user.id)
        .fetch_one(&mut *tx)
        .await?;
    let title = if status == "accepted" {
        "Kontak pemilik disetujui"
    } else {
        "Permintaan kontak ditolak"
    };
    let body = if status == "accepted" {
        format!(
            "Kamu sekarang dapat menghubungi {name}: {}",
            phone.as_deref().unwrap_or("nomor belum diisi")
        )
    } else {
        "Pemilik belum dapat membagikan kontaknya saat ini.".to_owned()
    };
    crate::services::notifications::notify(
        &mut *tx,
        Notification {
            user_id: &from,
            kind: "contact",
            title,
            body: &body,
            link: Some("#/permintaan-saya"),
        },
    )
    .await?;
    crate::services::audit::record_audit(
        &mut *tx,
        crate::services::audit::AuditEntry {
            actor_id: Some(&user.id),
            action: if status == "accepted" {
                "contact.accepted"
            } else {
                "contact.declined"
            },
            entity_type: "contact",
            entity_id: Some(id),
            description: &format!(
                "{} menjawab permintaan kontak untuk {}",
                user.name,
                row.get::<String, _>("item_name")
            ),
            metadata: json!({}),
        },
    )
    .await?;
    tx.commit().await?;
    Ok(json!({"id":id,"status":status,"phone":if status=="accepted"{phone}else{None}}))
}

pub async fn inbox(pool: &PgPool, user: &User) -> Result<Value, AppError> {
    let rows=sqlx::query("SELECT r.id request_id,r.borrower_id,r.item_id,i.name item_name,r.start_date,r.end_date,r.decided_at,CASE WHEN r.borrower_id=$1 THEN ou.name ELSE bu.name END partner_name,CASE WHEN r.borrower_id=$1 THEN ou.avatar_url ELSE bu.avatar_url END partner_avatar,(SELECT m.body FROM inbox_messages m WHERE m.request_id=r.id ORDER BY m.created_at DESC LIMIT 1) last_message,(SELECT m.created_at FROM inbox_messages m WHERE m.request_id=r.id ORDER BY m.created_at DESC LIMIT 1) last_message_at,(SELECT COUNT(*) FROM inbox_messages m WHERE m.request_id=r.id AND m.sender_id<>$1 AND m.read_at IS NULL) unread_count FROM borrow_requests r JOIN items i ON i.id=r.item_id JOIN users bu ON bu.id=r.borrower_id JOIN users ou ON ou.id=r.owner_id WHERE (r.borrower_id=$1 OR r.owner_id=$1) AND r.status='approved' AND r.handover_status='ready_for_pickup' AND (COALESCE(i.fee,0)<=0 OR EXISTS(SELECT 1 FROM payment_transactions p WHERE p.request_id=r.id AND p.status IN ('settlement','capture'))) ORDER BY COALESCE((SELECT MAX(m.created_at) FROM inbox_messages m WHERE m.request_id=r.id),r.decided_at) DESC").bind(&user.id).fetch_all(pool).await?;
    Ok(
        json!({"threads":rows.into_iter().map(|r|json!({"id":r.get::<String,_>("request_id"),"item":{"id":r.get::<String,_>("item_id"),"name":r.get::<String,_>("item_name")},"start_date":r.get::<String,_>("start_date"),"end_date":r.get::<String,_>("end_date"),"partner":{"name":r.get::<String,_>("partner_name"),"avatar_url":r.get::<Option<String>,_>("partner_avatar")},"last_message":r.get::<Option<String>,_>("last_message").unwrap_or_else(||"Pesanan siap. Mulai percakapan untuk mengatur pengambilan.".into()),"last_message_at":r.get::<Option<String>,_>("last_message_at").or_else(||r.get::<Option<String>,_>("decided_at")),"unread_count":r.get::<i64,_>("unread_count")})).collect::<Vec<_>>()}),
    )
}

pub async fn conversation(
    pool: &PgPool,
    user: &User,
    id: &str,
    body: Option<&str>,
) -> Result<Value, AppError> {
    let mut tx = pool.begin().await?;
    let request=sqlx::query("SELECT r.*,i.name item_name,i.fee FROM borrow_requests r JOIN items i ON i.id=r.item_id WHERE r.id=$1 AND (r.borrower_id=$2 OR r.owner_id=$2)").bind(id).bind(&user.id).fetch_optional(&mut *tx).await?.ok_or_else(||AppError::not_found("Pesanan tidak ditemukan."))?;
    let pay=sqlx::query_scalar::<_,Option<String>>("SELECT status FROM payment_transactions WHERE request_id=$1 ORDER BY created_at DESC LIMIT 1").bind(id).fetch_optional(&mut *tx).await?.flatten();
    let eligible = request.get::<String, _>("status") == "approved"
        && request.get::<String, _>("handover_status") == "ready_for_pickup"
        && (request.get::<i32, _>("fee") <= 0
            || pay
                .as_deref()
                .is_some_and(|s| ["settlement", "capture"].contains(&s)));
    if !eligible {
        return Err(AppError::conflict(
            "Chat tersedia setelah pesanan disetujui dan pembayaran berhasil.",
        ));
    }
    let borrower: String = request.get("borrower_id");
    let owner: String = request.get("owner_id");
    let is_borrower = borrower == user.id;
    let partner_id = if is_borrower { &owner } else { &borrower };
    let partner: String = sqlx::query_scalar("SELECT name FROM users WHERE id=$1")
        .bind(partner_id)
        .fetch_one(&mut *tx)
        .await?;
    if let Some(text) = body {
        let body_value = json!(text);
        let text = validate::text(Some(&body_value), "Pesan", 1, 1000, true)?;
        let msg = new_id("msg")?;
        let at = crate::services::auth::now_iso();
        sqlx::query("INSERT INTO inbox_messages(id,request_id,sender_id,body,created_at,read_at) VALUES($1,$2,$3,$4,$5,NULL)").bind(&msg).bind(id).bind(&user.id).bind(&text).bind(&at).execute(&mut *tx).await?;
        crate::services::notifications::notify(
            &mut *tx,
            Notification {
                user_id: partner_id,
                kind: "chat",
                title: &format!("Pesan baru · {}", request.get::<String, _>("item_name")),
                body: &format!(
                    "{}: {}",
                    user.name,
                    text.chars().take(120).collect::<String>()
                ),
                link: Some("#/inbox"),
            },
        )
        .await?;
        tx.commit().await?;
        return Ok(
            json!({"message":{"id":msg,"body":text,"created_at":at,"sender_id":user.id,"sender_name":user.name,"mine":true}}),
        );
    }
    let now = crate::services::auth::now_iso();
    sqlx::query("UPDATE inbox_messages SET read_at=$1 WHERE request_id=$2 AND sender_id<>$3 AND read_at IS NULL").bind(&now).bind(id).bind(&user.id).execute(&mut *tx).await?;
    let messages=sqlx::query("SELECT m.id,m.sender_id,m.body,m.created_at,m.read_at,u.name sender_name FROM inbox_messages m JOIN users u ON u.id=m.sender_id WHERE m.request_id=$1 ORDER BY m.created_at ASC LIMIT 300").bind(id).fetch_all(&mut *tx).await?;
    let item: String = request.get("item_name");
    tx.commit().await?;
    Ok(
        json!({"thread":{"id":id,"item_name":item,"partner_name":partner,"is_borrower":is_borrower,"whatsapp_url":null},"messages":messages.into_iter().map(|m|json!({"id":m.get::<String,_>("id"),"sender_id":m.get::<String,_>("sender_id"),"body":m.get::<String,_>("body"),"created_at":m.get::<String,_>("created_at"),"read_at":m.get::<Option<String>,_>("read_at"),"sender_name":m.get::<String,_>("sender_name"),"mine":m.get::<String,_>("sender_id")==user.id})).collect::<Vec<_>>()}),
    )
}

pub async fn report(pool: &PgPool, user: &User, payload: &Value) -> Result<Value, AppError> {
    let kind = validate::one_of(
        payload.get("target_type").unwrap_or(&Value::Null),
        "Jenis target",
        &["item", "user"],
    )?;
    let target = validate::text(payload.get("target_id"), "Target", 2, 60, true)?;
    let reason = validate::text(payload.get("reason"), "Alasan", 5, 200, true)?;
    let details = validate::text(payload.get("details"), "Detail", 0, 600, false)?;
    let exists = if kind == "item" {
        sqlx::query_scalar::<_, String>("SELECT id FROM items WHERE id=$1")
            .bind(&target)
            .fetch_optional(pool)
            .await?
            .is_some()
    } else {
        sqlx::query_scalar::<_, String>("SELECT id FROM users WHERE id=$1")
            .bind(&target)
            .fetch_optional(pool)
            .await?
            .is_some()
    };
    if !exists {
        return Err(AppError::not_found("Target laporan tidak ditemukan."));
    }
    let id = new_id("rep")?;
    let now = crate::services::auth::now_iso();
    let mut tx = pool.begin().await?;
    sqlx::query("INSERT INTO reports(id,reporter_id,target_type,target_id,reason,details,status,created_at,resolved_at) VALUES($1,$2,$3,$4,$5,$6,'open',$7,NULL)").bind(&id).bind(&user.id).bind(&kind).bind(&target).bind(&reason).bind(details).bind(&now).execute(&mut *tx).await?;
    crate::services::audit::record_audit(
        &mut *tx,
        crate::services::audit::AuditEntry {
            actor_id: Some(&user.id),
            action: "report.create",
            entity_type: "report",
            entity_id: Some(&id),
            description: &format!("{} melaporkan {} {}", user.name, kind, target),
            metadata: json!({}),
        },
    )
    .await?;
    let admins = sqlx::query_scalar::<_, String>(
        "SELECT id FROM users WHERE role='admin' AND status='active'",
    )
    .fetch_all(&mut *tx)
    .await?;
    for admin in admins {
        crate::services::notifications::notify(
            &mut *tx,
            Notification {
                user_id: &admin,
                kind: "report",
                title: "Laporan baru dari warga",
                body: &reason,
                link: Some("#/admin?panel=reports"),
            },
        )
        .await?;
    }
    tx.commit().await?;
    Ok(json!({"id":id}))
}

pub async fn dashboard_summary(pool: &PgPool, user: &User) -> Result<Value, AppError> {
    let r=sqlx::query("SELECT (SELECT COUNT(*) FROM items WHERE owner_id=$1 AND moderation_status='active') owned,(SELECT COUNT(*) FROM loans WHERE owner_id=$1 AND status='active') borrowed_out,(SELECT COUNT(*) FROM borrow_requests WHERE owner_id=$1 AND status='pending') incoming,(SELECT COUNT(*) FROM borrow_requests WHERE owner_id=$1 AND status='ready') incoming_ready,(SELECT COUNT(*) FROM borrow_requests WHERE borrower_id=$1 AND status IN ('pending','queued','ready')) my_pending,(SELECT COUNT(*) FROM queue_entries WHERE user_id=$1 AND status IN ('waiting','next','ready')) my_queue,(SELECT COUNT(*) FROM loans WHERE borrower_id=$1 AND status='active') borrowing,(SELECT COUNT(*) FROM loans WHERE (owner_id=$1 OR borrower_id=$1) AND status='active' AND end_date<CURRENT_DATE::text) overdue,(SELECT COUNT(*) FROM loans WHERE (owner_id=$1 OR borrower_id=$1) AND status='active' AND end_date BETWEEN CURRENT_DATE::text AND (CURRENT_DATE+3)::text) due_soon,(SELECT COUNT(*) FROM notifications WHERE user_id=$1 AND is_read=FALSE) unread")
      .bind(&user.id).fetch_one(pool).await?;
    let stats = json!({"items_owned":r.get::<i64,_>("owned"),"borrowed_out":r.get::<i64,_>("borrowed_out"),"incoming_pending":r.get::<i64,_>("incoming"),"incoming_ready":r.get::<i64,_>("incoming_ready"),"my_pending":r.get::<i64,_>("my_pending"),"my_queue":r.get::<i64,_>("my_queue"),"borrowing_active":r.get::<i64,_>("borrowing"),"overdue":r.get::<i64,_>("overdue"),"due_soon":r.get::<i64,_>("due_soon")});
    let today = chrono::Utc::now().date_naive().to_string();
    let activity=sqlx::query("SELECT a.*,u.name actor_name FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id WHERE a.actor_id=$1 ORDER BY a.created_at DESC LIMIT 6").bind(&user.id).fetch_all(pool).await?;
    let undo=sqlx::query("SELECT id,type,description,payload,actor_id,undoable,undone,created_at FROM actions WHERE undoable=TRUE AND undone=FALSE AND ($1='admin' OR actor_id=$2) ORDER BY created_at DESC LIMIT 10").bind(&user.role).bind(&user.id).fetch_all(pool).await?;
    Ok(
        json!({"stats":stats,"monthly":[],"categories":[],"recent_activity":activity.into_iter().map(|a|json!({"id":a.get::<String,_>("id"),"actor_id":a.get::<Option<String>,_>("actor_id"),"actor_name":a.get::<Option<String>,_>("actor_name"),"action":a.get::<String,_>("action"),"entity_type":a.get::<String,_>("entity_type"),"entity_id":a.get::<Option<String>,_>("entity_id"),"description":a.get::<String,_>("description"),"metadata":a.get::<sqlx::types::Json<Value>,_>("metadata").0,"created_at":a.get::<String,_>("created_at")})).collect::<Vec<_>>(),"undo":{"available":!undo.is_empty(),"top":undo.first().map(|a|json!({"id":a.get::<String,_>("id"),"type":a.get::<String,_>("type"),"description":a.get::<String,_>("description"),"payload":a.get::<sqlx::types::Json<Value>,_>("payload").0,"actor_id":a.get::<String,_>("actor_id"),"undoable":a.get::<bool,_>("undoable"),"undone":a.get::<bool,_>("undone"),"created_at":a.get::<String,_>("created_at")})),"stack":[],"size":undo.len()},"unread_notifications":r.get::<i64,_>("unread"),"today":today,"due_window_end":(chrono::Utc::now().date_naive()+chrono::Days::new(3)).to_string()}),
    )
}

pub async fn dashboard_panel(pool: &PgPool, user: &User, owner: bool) -> Result<Value, AppError> {
    let requests = crate::services::requests::list_requests(pool, &user.id, owner).await?;
    let sql_owner = "SELECT to_jsonb(l)||jsonb_build_object('item_name',i.name,'item_photos',i.photos,'owner_name',ou.name,'borrower_name',bu.name,'owner_block',ob.name,'borrower_block',bb.name) AS row FROM loans l JOIN items i ON i.id=l.item_id JOIN users ou ON ou.id=l.owner_id JOIN users bu ON bu.id=l.borrower_id LEFT JOIN blocks ob ON ob.id=ou.block_id LEFT JOIN blocks bb ON bb.id=bu.block_id WHERE l.status='active' AND l.owner_id=$1 ORDER BY l.end_date";
    let sql_borrower = "SELECT to_jsonb(l)||jsonb_build_object('item_name',i.name,'item_photos',i.photos,'owner_name',ou.name,'borrower_name',bu.name,'owner_block',ob.name,'borrower_block',bb.name) AS row FROM loans l JOIN items i ON i.id=l.item_id JOIN users ou ON ou.id=l.owner_id JOIN users bu ON bu.id=l.borrower_id LEFT JOIN blocks ob ON ob.id=ou.block_id LEFT JOIN blocks bb ON bb.id=bu.block_id WHERE l.status='active' AND l.borrower_id=$1 ORDER BY l.end_date";
    let rows = if owner {
        sqlx::query(sql_owner)
    } else {
        sqlx::query(sql_borrower)
    }
    .bind(&user.id)
    .fetch_all(pool)
    .await?;
    let loans = rows
        .into_iter()
        .map(|r| r.get::<sqlx::types::Json<Value>, _>("row").0)
        .collect::<Vec<_>>();
    if owner {
        Ok(
            json!({"items":crate::services::items::list_mine(pool,&user.id).await?,"incoming":requests,"loans_out":loans,"today":chrono::Utc::now().date_naive().to_string()}),
        )
    } else {
        Ok(
            json!({"requests":requests,"queue":crate::services::requests::my_queue(pool,&user.id).await?,"loans_in":loans,"today":chrono::Utc::now().date_naive().to_string()}),
        )
    }
}

pub async fn history(pool: &PgPool, user: &User, filter: &str) -> Result<Value, AppError> {
    let rows=sqlx::query("SELECT to_jsonb(l)||jsonb_build_object('item_name',i.name,'item_photos',i.photos,'owner_name',ou.name,'borrower_name',bu.name,'owner_block',ob.name,'borrower_block',bb.name,'request_status',r.status) AS row FROM loans l JOIN items i ON i.id=l.item_id JOIN users ou ON ou.id=l.owner_id JOIN users bu ON bu.id=l.borrower_id LEFT JOIN blocks ob ON ob.id=ou.block_id LEFT JOIN blocks bb ON bb.id=bu.block_id LEFT JOIN borrow_requests r ON r.id=l.request_id WHERE l.owner_id=$1 OR l.borrower_id=$1 ORDER BY COALESCE(l.returned_at,l.start_date) DESC").bind(&user.id).fetch_all(pool).await?;
    let today = chrono::Utc::now().date_naive().to_string();
    let mut entries=rows.into_iter().map(|r|{let mut v=r.get::<sqlx::types::Json<Value>,_>("row").0;let overdue=v["status"]=="active"&&v["end_date"].as_str().unwrap_or_default()<today.as_str();let status=if overdue{"late".to_owned()}else{v["status"].as_str().unwrap_or_default().to_owned()};v["kind"]=json!("loan");v["status"]=json!(status);v["role"]=json!(if v["borrower_id"]==user.id{"borrower"}else{"owner"});v["item"]=json!({"id":v["item_id"],"name":v["item_name"],"photos":v["item_photos"]});v["owner"]=json!({"id":v["owner_id"],"name":v["owner_name"],"block_name":v["owner_block"]});v["borrower"]=json!({"id":v["borrower_id"],"name":v["borrower_name"],"block_name":v["borrower_block"]});v["late_days"]=json!(v["late_days"].as_i64().unwrap_or(0));v}).collect::<Vec<_>>();
    let cancelled=sqlx::query("SELECT to_jsonb(r)||jsonb_build_object('item_name',i.name,'item_photos',i.photos,'owner_name',ou.name,'borrower_name',bu.name) AS row FROM borrow_requests r JOIN items i ON i.id=r.item_id JOIN users ou ON ou.id=r.owner_id JOIN users bu ON bu.id=r.borrower_id WHERE r.borrower_id=$1 AND r.status IN ('cancelled','rejected') ORDER BY r.requested_at DESC").bind(&user.id).fetch_all(pool).await?;
    for r in cancelled {
        let mut v = r.get::<sqlx::types::Json<Value>, _>("row").0;
        v["kind"] = json!("request");
        v["role"] = json!("borrower");
        v["item"] = json!({"id":v["item_id"],"name":v["item_name"],"photos":v["item_photos"]});
        v["owner"] = json!({"id":v["owner_id"],"name":v["owner_name"]});
        v["borrower"] = json!({"id":v["borrower_id"],"name":v["borrower_name"]});
        v["late_days"] = json!(0);
        entries.push(v);
    }
    if filter != "all" {
        entries.retain(|v| v["status"] == filter);
    }
    Ok(json!({"filter":filter,"entries":entries}))
}

pub async fn deadlines(pool: &PgPool, user: &User) -> Result<Value, AppError> {
    let rows=sqlx::query("SELECT to_jsonb(l)||jsonb_build_object('item_name',i.name,'owner_name',ou.name,'borrower_name',bu.name) AS row FROM loans l JOIN items i ON i.id=l.item_id JOIN users ou ON ou.id=l.owner_id JOIN users bu ON bu.id=l.borrower_id WHERE (l.owner_id=$1 OR l.borrower_id=$1) AND l.status='active' AND l.end_date<=(CURRENT_DATE+7)::text ORDER BY l.end_date").bind(&user.id).fetch_all(pool).await?;
    Ok(
        json!({"deadlines":rows.into_iter().map(|r|{let mut v=r.get::<sqlx::types::Json<Value>,_>("row").0;v["side"]=json!(if v["owner_id"]==user.id{"owner"}else{"borrower"});v}).collect::<Vec<_>>()}),
    )
}
