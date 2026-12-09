use sqlx::{Executor, Postgres};

use crate::{error::AppError, utils::ids::new_id};

pub struct Notification<'a> {
    pub user_id: &'a str,
    pub kind: &'a str,
    pub title: &'a str,
    pub body: &'a str,
    pub link: Option<&'a str>,
}

pub async fn notify<'e, E>(executor: E, notification: Notification<'_>) -> Result<(), AppError>
where
    E: Executor<'e, Database = Postgres>,
{
    sqlx::query("INSERT INTO notifications (id,user_id,type,title,body,link,is_read,created_at) VALUES ($1,$2,$3,$4,$5,$6,FALSE,$7)")
        .bind(new_id("ntf")?).bind(notification.user_id).bind(notification.kind).bind(notification.title)
        .bind(notification.body).bind(notification.link).bind(crate::services::auth::now_iso())
        .execute(executor).await?;
    Ok(())
}
