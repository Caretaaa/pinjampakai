use axum::{
    extract::{Path, Query, State},
    routing::get,
    Extension, Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::{AssertSqlSafe, PgPool, Row};

use crate::{
    app::AppState,
    error::AppError,
    middleware::auth::unavailable_pool,
    services::auth::User,
    structures::{flatten_tree, to_nested, BlockGraph},
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/categories", get(categories))
        .route("/categories/{id}/items", get(category_items))
        .route("/blocks", get(blocks))
        .route("/community", get(community))
        .route("/nearby", get(nearby))
        .route("/structures", get(structures))
        .route("/items", get(items))
        .route("/items/{id}", get(item_detail))
        .route("/items/{id}/queue", get(item_queue))
}

fn pool(state: &AppState) -> Result<&PgPool, AppError> {
    state.pool.as_ref().ok_or_else(unavailable_pool)
}

pub(crate) fn public_item(
    raw: &Value,
    viewer: Option<&User>,
    path: Vec<String>,
    distance_m: Option<f64>,
) -> Value {
    let owner_id = raw["owner_id"].as_str().unwrap_or_default();
    let viewer_is_owner = viewer.is_some_and(|u| u.id == owner_id);
    let admin = viewer.is_some_and(|u| u.role == "admin");
    let block_id = raw["block_id"].clone();
    let photos = raw["photos"]
        .as_array()
        .cloned()
        .or_else(|| {
            raw["photos"]
                .as_str()
                .and_then(|s| serde_json::from_str::<Vec<Value>>(s).ok())
        })
        .unwrap_or_default();
    let category_path = raw["category_path"]
        .as_array()
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(str::to_owned)
                .collect::<Vec<_>>()
        })
        .unwrap_or(path);
    let root_id = raw["category_root_id"]
        .as_str()
        .map(|s| json!(s))
        .unwrap_or_else(|| raw["category_id"].clone());
    let mut output = json!({
        "id":raw["id"],"name":raw["name"],"description":raw["description"],"condition":raw["condition"],"availability":raw["availability"],
        "max_days":raw["max_days"],"rules":raw["rules"].as_str().unwrap_or(""),"deposit":raw["deposit"],"fee":raw["fee"],"photos":photos,
        "is_verified":raw["is_verified"],"moderation_status":raw["moderation_status"],"borrow_count":raw["borrow_count"],"view_count":raw["view_count"],"created_at":raw["created_at"],
        "category":{"id":raw["category_id"],"name":raw["category_name"],"slug":raw["category_slug"],"path":category_path,"root_id":root_id},
        "block":{"id":block_id,"name":raw["block_name"]},
        "owner":{"id":owner_id,"name":raw["owner_name"],"avatar_url":raw["owner_avatar"],"rating":raw["owner_rating"].as_f64().unwrap_or(5.0),"review_count":raw["owner_reviews"].as_i64().unwrap_or(0),"block_id":raw["block_id"],"block_name":raw["block_name"]},
        "distance_m":distance_m,"queue_count":raw["queue_count"].as_i64().unwrap_or(0),"is_owner":viewer_is_owner,"next_available":raw["next_available"]
    });
    if viewer_is_owner || admin {
        output["pickup_address"] = raw["pickup_address"].clone();
        output["maps_url"] = raw["maps_url"].clone();
        output["whatsapp_enabled"] = raw["whatsapp_enabled"].clone();
    }
    output
}

async fn category_data(pool: &PgPool) -> Result<(Vec<Value>, Vec<Value>), AppError> {
    let categories = sqlx::query("SELECT id,name,slug,parent_id,icon,sort_order FROM categories ORDER BY sort_order,name")
        .fetch_all(pool).await?.into_iter().map(|r| json!({
            "id":r.get::<String,_>("id"),"name":r.get::<String,_>("name"),"slug":r.get::<String,_>("slug"),
            "parent_id":r.get::<Option<String>,_>("parent_id"),"icon":r.get::<Option<String>,_>("icon"),"sort_order":r.get::<i32,_>("sort_order")
        })).collect::<Vec<_>>();
    let counts = sqlx::query("SELECT category_id,availability FROM items WHERE moderation_status='active'")
        .fetch_all(pool).await?.into_iter().map(|r| json!({"category_id":r.get::<String,_>("category_id"),"availability":r.get::<String,_>("availability")})).collect();
    Ok((categories, counts))
}

async fn categories(State(state): State<AppState>) -> Result<Json<Value>, AppError> {
    let (rows, items) = category_data(pool(&state)?).await?;
    let mut nested = to_nested(rows.clone());
    fn decorate(nodes: &mut [Value], items: &[Value]) {
        for n in nodes {
            let id = n["id"].clone();
            let mut ids = vec![id.clone()];
            fn descendants(n: &Value, ids: &mut Vec<Value>) {
                if let Some(children) = n["children"].as_array() {
                    for c in children {
                        ids.push(c["id"].clone());
                        descendants(c, ids);
                    }
                }
            }
            descendants(n, &mut ids);
            let total = items
                .iter()
                .filter(|i| ids.contains(&i["category_id"]))
                .count();
            let available = items
                .iter()
                .filter(|i| ids.contains(&i["category_id"]) && i["availability"] == "available")
                .count();
            n["item_count"] = json!(total);
            n["available_count"] = json!(available);
            if let Some(children) = n["children"].as_array_mut() {
                decorate(children, items);
            }
        }
    }
    decorate(&mut nested, &items);
    Ok(Json(
        json!({"categories":nested,"flat":flatten_tree(&nested)}),
    ))
}

async fn category_items(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Value>, AppError> {
    let p = pool(&state)?;
    let (rows, _) = category_data(p).await?;
    let nested = to_nested(rows.clone());
    let flat = flatten_tree(&nested);
    let node = flat
        .iter()
        .find(|n| n["id"] == id || n["slug"] == id)
        .cloned()
        .ok_or_else(|| AppError::not_found("Kategori tidak ditemukan."))?;
    let mut ids = vec![node["id"].clone()];
    fn collect(node: &Value, ids: &mut Vec<Value>) {
        if let Some(children) = node["children"].as_array() {
            for c in children {
                ids.push(c["id"].clone());
                collect(c, ids)
            }
        }
    }
    if let Some(original) = nested.iter().find(|n| n["id"] == node["id"]) {
        collect(original, &mut ids)
    } else {
        fn find(n: &[Value], id: &Value) -> Option<Value> {
            for x in n {
                if &x["id"] == id {
                    return Some(x.clone());
                }
                if let Some(c) = find(x["children"].as_array()?, id) {
                    return Some(c);
                }
            }
            None
        }
        if let Some(found) = find(&nested, &node["id"]) {
            collect(&found, &mut ids)
        }
    }
    let items=sqlx::query("SELECT id,category_id,availability FROM items WHERE moderation_status='active' AND category_id=ANY($1)")
        .bind(ids.iter().filter_map(Value::as_str).collect::<Vec<_>>()).fetch_all(p).await?
        .into_iter().map(|r|json!({"id":r.get::<String,_>("id"),"category_id":r.get::<String,_>("category_id"),"availability":r.get::<String,_>("availability")})).collect::<Vec<_>>();
    Ok(Json(
        json!({"category":{"id":node["id"],"name":node["name"]},"items":items}),
    ))
}

async fn blocks(State(state): State<AppState>) -> Result<Json<Value>, AppError> {
    let rows = sqlx::query("SELECT to_jsonb(b)||jsonb_build_object('member_count',COUNT(u.id)::int) AS block FROM blocks b LEFT JOIN users u ON u.block_id=b.id AND u.status='active' GROUP BY b.id ORDER BY b.name")
        .fetch_all(pool(&state)?)
        .await?;
    Ok(Json(
        json!({"blocks":rows.into_iter().map(|r|r.get::<Value,_>("block")).collect::<Vec<_>>()}),
    ))
}
async fn community(State(state): State<AppState>) -> Result<Json<Value>, AppError> {
    let p = pool(&state)?;
    let settings=sqlx::query("SELECT key,value FROM settings WHERE key IN ('community_name','city','address','allow_queue','contact_policy')").fetch_all(p).await?;
    let mut cfg = serde_json::Map::new();
    for r in settings {
        let k: String = r.get("key");
        cfg.insert(k, r.get("value"));
    }
    let blocks=sqlx::query("SELECT to_jsonb(b)||jsonb_build_object('member_count',COUNT(u.id)::int) AS block FROM blocks b LEFT JOIN users u ON u.block_id=b.id AND u.status='active' GROUP BY b.id ORDER BY b.name").fetch_all(p).await?.into_iter().map(|r|r.get::<Value,_>("block")).collect::<Vec<_>>();
    let counts=sqlx::query("SELECT (SELECT COUNT(*)::int FROM users WHERE status='active') members,(SELECT COUNT(*)::int FROM items WHERE moderation_status='active') items,(SELECT COUNT(*)::int FROM loans) loans,(SELECT COUNT(*)::int FROM items WHERE availability='available' AND moderation_status='active') available").fetch_one(p).await?;
    Ok(Json(
        json!({"name":cfg.get("community_name").cloned().unwrap_or(json!("PinjamPakai")),"city":cfg.get("city"),"address":cfg.get("address"),"allow_queue":cfg.get("allow_queue").cloned().unwrap_or(json!(true)),"contact_policy":cfg.get("contact_policy"),"blocks":blocks,"counts":{"members":counts.get::<i32,_>("members"),"items":counts.get::<i32,_>("items"),"loans":counts.get::<i32,_>("loans"),"available":counts.get::<i32,_>("available")}}),
    ))
}

#[derive(Deserialize)]
struct NearbyQuery {
    block_id: Option<String>,
    category: Option<String>,
    limit: Option<usize>,
}
async fn nearby(
    State(state): State<AppState>,
    Query(q): Query<NearbyQuery>,
    Extension(viewer): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    let p = pool(&state)?;
    let from = q
        .block_id
        .or_else(|| viewer.as_ref().and_then(|x| x.block_id.clone()));
    let blocks = sqlx::query("SELECT id,name,description FROM blocks ORDER BY name")
        .fetch_all(p)
        .await?;
    let edges = sqlx::query("SELECT from_block,to_block,meters FROM block_edges")
        .fetch_all(p)
        .await?;
    let mut graph = BlockGraph::default();
    for b in &blocks {
        let id: String = b.get("id");
        graph.add_vertex(&id);
    }
    for e in edges {
        graph.add_edge(
            &e.get::<String, _>("from_block"),
            &e.get::<String, _>("to_block"),
            e.get::<i32, _>("meters") as f64,
        );
    }
    let item_rows=sqlx::query("SELECT to_jsonb(i) || jsonb_build_object('owner_name',u.name,'owner_avatar',u.avatar_url,'owner_rating',u.rating,'owner_reviews',u.review_count,'block_name',b.name,'category_name',c.name,'category_slug',c.slug) item FROM items i JOIN users u ON u.id=i.owner_id JOIN blocks b ON b.id=i.block_id JOIN categories c ON c.id=i.category_id WHERE i.moderation_status='active' AND i.availability='available' AND ($1::text IS NULL OR i.category_id=$1) ORDER BY i.borrow_count DESC").bind(q.category).fetch_all(p).await?;
    let paths = from
        .as_deref()
        .map(|s| graph.dijkstra(s))
        .unwrap_or_default();
    let mut block_json = Vec::new();
    let mut all_items = Vec::new();
    for b in blocks {
        let id: String = b.get("id");
        let name: String = b.get("name");
        let path = paths.get(&id);
        let selected = item_rows
            .iter()
            .filter_map(|r| {
                let v: Value = r.get("item");
                (v["block_id"] == id).then_some(v)
            })
            .collect::<Vec<_>>();
        block_json.push(json!({"id":id,"name":name,"description":b.get::<Option<String>,_>("description"),"distance_m":path.map(|p|p.distance),"distance_label":if from.as_deref()==Some(id.as_str()){"Blok kamu".to_owned()}else if let Some(p)=path{format!("{:.2} km",p.distance/1000.0)}else{"Tidak terhubung".to_owned()},"path":path.map(|p|p.path.clone()).unwrap_or_default(),"item_count":selected.len(),"items":selected.iter().take(4).map(|x|json!({"id":x["id"],"name":x["name"],"condition":x["condition"],"photos":x["photos"],"owner_name":x["owner_name"],"deposit":x["deposit"]})).collect::<Vec<_>>() }));
    }
    block_json.sort_by(|a, b| {
        a["distance_m"]
            .as_f64()
            .unwrap_or(f64::MAX)
            .total_cmp(&b["distance_m"].as_f64().unwrap_or(f64::MAX))
    });
    for r in item_rows {
        let mut v: Value = r.get("item");
        let d = v["block_id"]
            .as_str()
            .and_then(|id| paths.get(id).map(|p| p.distance));
        v["distance_m"] = d.map(|d| json!(d)).unwrap_or(Value::Null);
        let distance = v["distance_m"].as_f64();
        all_items.push(public_item(
            &v,
            viewer.as_ref(),
            vec![v["category_name"].as_str().unwrap_or_default().to_owned()],
            distance,
        ))
    }
    all_items.sort_by(|a, b| {
        a["distance_m"]
            .as_f64()
            .unwrap_or(f64::MAX)
            .total_cmp(&b["distance_m"].as_f64().unwrap_or(f64::MAX))
    });
    let closest = block_json
        .iter()
        .filter(|b| {
            Some(b["id"].as_str().unwrap_or_default()) != from.as_deref()
                && b["distance_m"].is_number()
        })
        .take(3)
        .cloned()
        .collect::<Vec<_>>();
    let edges_json=sqlx::query("SELECT from_block,to_block,meters FROM block_edges ORDER BY from_block,to_block").fetch_all(p).await?.into_iter().map(|e|json!({"from":e.get::<String,_>("from_block"),"to":e.get::<String,_>("to_block"),"meters":e.get::<i32,_>("meters")})).collect::<Vec<_>>();
    Ok(Json(
        json!({"graph":{"vertices":graph.vertices(),"edges":edges_json},"blocks":block_json,"closest_blocks":closest,"items":all_items.into_iter().take(q.limit.unwrap_or(30).clamp(1,60)).collect::<Vec<_>>()}),
    ))
}

async fn structures(
    State(state): State<AppState>,
    Extension(viewer): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    let p = pool(&state)?;
    let (cats, items_for_counts) = category_data(p).await?;
    let tree = crate::structures::CategoryTree::new(cats.clone());
    let mut nested = to_nested(cats);
    fn decorate(nodes: &mut [Value], items: &[Value]) {
        for node in nodes {
            let mut ids = vec![node["id"].clone()];
            fn descendants(n: &Value, ids: &mut Vec<Value>) {
                if let Some(children) = n["children"].as_array() {
                    for c in children {
                        ids.push(c["id"].clone());
                        descendants(c, ids);
                    }
                }
            }
            descendants(node, &mut ids);
            node["item_count"] = json!(items
                .iter()
                .filter(|item| ids.contains(&item["category_id"]))
                .count());
            node["available_count"] = json!(items
                .iter()
                .filter(|item| ids.contains(&item["category_id"])
                    && item["availability"] == "available")
                .count());
            if let Some(children) = node["children"].as_array_mut() {
                decorate(children, items);
            }
        }
    }
    decorate(&mut nested, &items_for_counts);
    let flat = flatten_tree(&nested);
    let available=sqlx::query("SELECT i.id,i.name,b.name block_name FROM items i JOIN blocks b ON b.id=i.block_id WHERE i.availability='available' AND i.moderation_status='active' ORDER BY i.created_at DESC").fetch_all(p).await?;
    let queue=sqlx::query("SELECT q.*,i.name item_name,u.name user_name,b.name block_name FROM queue_entries q JOIN items i ON i.id=q.item_id JOIN users u ON u.id=q.user_id LEFT JOIN blocks b ON b.id=u.block_id WHERE q.status IN ('waiting','next','ready') ORDER BY q.item_id,q.position").fetch_all(p).await?;
    let blocks = sqlx::query("SELECT id,name FROM blocks ORDER BY name")
        .fetch_all(p)
        .await?;
    let edges = sqlx::query(
        "SELECT from_block,to_block,meters FROM block_edges ORDER BY from_block,to_block",
    )
    .fetch_all(p)
    .await?;
    let mut graph = BlockGraph::default();
    for block in &blocks {
        graph.add_vertex(&block.get::<String, _>("id"));
    }
    for edge in &edges {
        graph.add_edge(
            &edge.get::<String, _>("from_block"),
            &edge.get::<String, _>("to_block"),
            edge.get::<i32, _>("meters") as f64,
        );
    }
    let groups=queue.iter().map(|r|json!({"id":r.get::<String,_>("id"),"position":r.get::<i32,_>("position"),"status":r.get::<String,_>("status"),"user_name":r.get::<String,_>("user_name"),"block_name":r.get::<Option<String>,_>("block_name"),"joined_at":r.get::<String,_>("joined_at")})).collect::<Vec<_>>();
    let mut queues = Vec::<Value>::new();
    for r in &queue {
        let id: String = r.get("item_id");
        if !queues.iter().any(|q| q["item"]["id"] == id) {
            queues
                .push(json!({"item":{"id":id,"name":r.get::<String,_>("item_name")},"entries":[]}));
        }
        if let Some(q) = queues.iter_mut().find(|q| q["item"]["id"] == id) {
            q["entries"].as_array_mut().unwrap().push(
                groups[queue
                    .iter()
                    .position(|x| x.get::<String, _>("id") == r.get::<String, _>("id"))
                    .unwrap()]
                .clone(),
            );
        }
    }
    for q in &mut queues {
        let entries = q["entries"].as_array().cloned().unwrap_or_default();
        q["head"] = entries.first().cloned().unwrap_or(Value::Null);
        q["size"] = json!(entries.len());
        q["isEmpty"] = json!(entries.is_empty());
    }
    let origin = viewer.as_ref().and_then(|u| u.block_id.as_deref());
    let paths = origin.map(|id| graph.dijkstra(id)).unwrap_or_default();
    let vertices=blocks.iter().map(|b|{let id:String=b.get("id");let path=paths.get(&id);json!({"id":id,"name":b.get::<String,_>("name"),"distance_m":path.map(|p|p.distance),"path":path.map(|p|p.path.clone()).unwrap_or_default(),"is_me":origin==Some(id.as_str())})}).collect::<Vec<_>>();
    let nearest = origin
        .map(|id| {
            graph
                .nearest_blocks(id, None, None)
                .into_iter()
                .take(5)
                .map(|b| json!({"id":b.id,"distance":b.distance,"hops":b.hops,"path":b.path}))
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let edges_v=edges.iter().map(|e|json!({"from":e.get::<String,_>("from_block"),"to":e.get::<String,_>("to_block"),"meters":e.get::<i32,_>("meters")})).collect::<Vec<_>>();
    let action_rows=sqlx::query("SELECT a.id,a.type,a.description,a.payload,a.actor_id,u.name actor_name,a.undoable,a.undone,a.created_at FROM actions a LEFT JOIN users u ON u.id=a.actor_id WHERE a.undoable=TRUE AND a.undone=FALSE ORDER BY a.created_at ASC LIMIT 30").fetch_all(p).await?;
    let action_values=action_rows.iter().map(|r|json!({"id":r.get::<String,_>("id"),"type":r.get::<String,_>("type"),"description":r.get::<String,_>("description"),"payload":r.get::<Value,_>("payload"),"actor_id":r.get::<Option<String>,_>("actor_id"),"actor_name":r.get::<Option<String>,_>("actor_name"),"undoable":r.get::<bool,_>("undoable"),"undone":r.get::<bool,_>("undone"),"created_at":r.get::<String,_>("created_at")})).collect::<Vec<_>>();
    let stack = crate::structures::ActivityStack::from_entries(action_values);
    let breakdown = crate::structures::count_category_breakdown(&tree, &items_for_counts);
    let root_counts=tree.get_roots().iter().map(|root|json!({"id":root.id,"name":root.name,"total":crate::structures::count_items_recursive(&tree,&root.id,&items_for_counts,false),"available":crate::structures::count_items_recursive(&tree,&root.id,&items_for_counts,true)})).collect::<Vec<_>>();
    Ok(Json(
        json!({"today":chrono::Utc::now().format("%Y-%m-%d").to_string(),"tree":{"structure":"tree","total_nodes":flat.len(),"roots":nested},"linked_list":{"structure":"singly-linked-list","size":available.len(),"head":available.first().map(|r|json!({"id":r.get::<String,_>("id"),"name":r.get::<String,_>("name"),"block_name":r.get::<String,_>("block_name"),"node":1})),"items":available.iter().enumerate().map(|(i,r)|json!({"id":r.get::<String,_>("id"),"name":r.get::<String,_>("name"),"block_name":r.get::<String,_>("block_name"),"node":i+1,"index":i,"next":i+1})).collect::<Vec<_>>()},"queues":{"structure":"queue-fifo","groups":queues,"waiting_total":queue.len()},"graph":{"structure":"weighted-graph","vertices":vertices,"edges":edges_v,"nearest":nearest,"algorithm":"Dijkstra (jarak meter) + BFS (jumlah blok)"},"stack":{"structure":"stack-lifo","size":stack.size(),"top":stack.peek(),"actions":stack.to_array().into_iter().take(10).collect::<Vec<_>>()},"recursion":{"breakdown":breakdown,"roots":root_counts}}),
    ))
}

#[derive(Deserialize)]
struct ItemFilters {
    q: Option<String>,
    category: Option<String>,
    status: Option<String>,
    condition: Option<String>,
    block: Option<String>,
    max_distance: Option<i64>,
    available_from: Option<String>,
    available_to: Option<String>,
    sort: Option<String>,
    page: Option<usize>,
    limit: Option<usize>,
}
const ITEM_SELECT:&str="SELECT to_jsonb(i) || jsonb_build_object('category_name',c.name,'category_slug',c.slug,'category_path',(WITH RECURSIVE p(id,parent_id,name,depth) AS (SELECT id,parent_id,name,0 FROM categories WHERE id=i.category_id UNION ALL SELECT c2.id,c2.parent_id,c2.name,p.depth+1 FROM categories c2 JOIN p ON p.parent_id=c2.id) SELECT jsonb_agg(name ORDER BY depth DESC) FROM p),'category_root_id',(WITH RECURSIVE p(id,parent_id,depth) AS (SELECT id,parent_id,0 FROM categories WHERE id=i.category_id UNION ALL SELECT c2.id,c2.parent_id,p.depth+1 FROM categories c2 JOIN p ON p.parent_id=c2.id) SELECT id FROM p ORDER BY depth DESC LIMIT 1),'block_name',b.name,'owner_name',u.name,'owner_avatar',u.avatar_url,'owner_rating',u.rating,'owner_reviews',u.review_count,'queue_count',(SELECT count(*) FROM queue_entries q WHERE q.item_id=i.id AND q.status IN ('waiting','next','ready')),'next_available',(SELECT MAX(end_date) FROM loans l WHERE l.item_id=i.id AND l.status='active')) item FROM items i JOIN categories c ON c.id=i.category_id JOIN blocks b ON b.id=i.block_id JOIN users u ON u.id=i.owner_id";
async fn items(
    State(state): State<AppState>,
    Query(f): Query<ItemFilters>,
    Extension(viewer): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    let p = pool(&state)?;
    let mut clauses = vec!["i.moderation_status='active'".to_string()];
    let mut binds = Vec::<String>::new();
    if let Some(q) = f.q.filter(|s| !s.is_empty()) {
        let q = q.trim();
        if q.is_empty() || q.chars().count() > 80 {
            return Err(AppError::validation(
                "Pencarian tidak valid.",
                json!({"field":"q"}),
            ));
        }
        binds.push(format!("%{}%", q.replace('%', "\\%").replace('_', "\\_")));
        clauses.push(format!(
            "(i.name ILIKE ${} OR i.description ILIKE ${} OR u.name ILIKE ${} OR c.name ILIKE ${})",
            binds.len(),
            binds.len(),
            binds.len(),
            binds.len()
        ));
    }
    if let Some(cat) = f.category {
        let category =
            sqlx::query("SELECT id FROM categories WHERE id=$1 OR lower(slug)=lower($1)")
                .bind(&cat)
                .fetch_optional(p)
                .await?
                .map(|r| r.get::<String, _>("id"));
        let Some(category) = category else {
            return Err(AppError::validation(
                "Kategori tidak ditemukan.",
                json!({"field":"category"}),
            ));
        };
        binds.push(category);
        clauses.push(format!("(i.category_id=${0} OR i.category_id IN (WITH RECURSIVE descendants(id) AS (SELECT id FROM categories WHERE id=${0} UNION ALL SELECT c.id FROM categories c JOIN descendants d ON c.parent_id=d.id) SELECT id FROM descendants))",binds.len()));
    }
    if let Some(s) = f.status.filter(|s| s != "all") {
        if !["available", "borrowed"].contains(&s.as_str()) {
            return Err(AppError::validation(
                "Status tidak valid.",
                json!({"field":"status"}),
            ));
        }
        binds.push(s);
        clauses.push(format!("i.availability=${}", binds.len()));
    }
    if let Some(c) = f.condition {
        if !["Baru", "Sangat Baik", "Baik", "Perlu Perhatian"].contains(&c.as_str()) {
            return Err(AppError::validation(
                "Kondisi tidak valid.",
                json!({"field":"condition"}),
            ));
        }
        binds.push(c);
        clauses.push(format!("i.condition=${}", binds.len()));
    }
    if let Some(b) = f.block {
        let exists: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM blocks WHERE id=$1)")
            .bind(&b)
            .fetch_one(p)
            .await?;
        if !exists {
            return Err(AppError::validation(
                "Blok tidak ditemukan.",
                json!({"field":"block"}),
            ));
        }
        binds.push(b);
        clauses.push(format!("i.block_id=${}", binds.len()));
    }
    if let Some(start) = &f.available_from {
        let end = f.available_to.as_deref().unwrap_or(start);
        if chrono::NaiveDate::parse_from_str(start, "%Y-%m-%d").is_err()
            || chrono::NaiveDate::parse_from_str(end, "%Y-%m-%d").is_err()
            || end < start.as_str()
        {
            return Err(AppError::validation(
                "Tanggal selesai tidak boleh sebelum tanggal mulai.",
                json!({"field":"available_to"}),
            ));
        }
        binds.push(end.to_owned());
        let end_param = binds.len();
        binds.push(start.clone());
        let start_param = binds.len();
        clauses.push(format!("NOT EXISTS(SELECT 1 FROM loans l WHERE l.item_id=i.id AND l.status='active' AND l.start_date <= ${} AND l.end_date >= ${})",end_param,start_param));
    }
    let sort = f.sort.as_deref().unwrap_or("newest");
    let order = match sort {
        "popular" => "i.borrow_count DESC,i.view_count DESC,i.created_at DESC",
        "newest" | "nearest" => "i.created_at DESC",
        _ => {
            return Err(AppError::validation(
                "Urutan tidak valid.",
                json!({"field":"sort"}),
            ))
        }
    };
    let sql = format!(
        "{ITEM_SELECT} WHERE {} ORDER BY {order} LIMIT 200",
        clauses.join(" AND ")
    );
    let mut query = sqlx::query(AssertSqlSafe(sql.as_str()));
    for b in binds {
        query = query.bind(b);
    }
    let mut vals = query
        .fetch_all(p)
        .await?
        .into_iter()
        .map(|r| r.get::<Value, _>("item"))
        .collect::<Vec<_>>();
    if let Some(max) = f.max_distance {
        if !(1..=20_000).contains(&max) {
            return Err(AppError::validation(
                "Jarak maksimum tidak valid.",
                json!({"field":"max_distance"}),
            ));
        }
    }
    let mut distances = std::collections::HashMap::<String, f64>::new();
    if let Some(origin) = viewer.as_ref().and_then(|u| u.block_id.as_deref()) {
        let rows = sqlx::query("SELECT from_block,to_block,meters FROM block_edges")
            .fetch_all(p)
            .await?;
        let mut graph = BlockGraph::default();
        for row in rows {
            graph.add_edge(
                &row.get::<String, _>("from_block"),
                &row.get::<String, _>("to_block"),
                row.get::<i32, _>("meters") as f64,
            );
        }
        distances = graph
            .dijkstra(origin)
            .into_iter()
            .map(|(id, path)| (id, path.distance))
            .collect();
    }
    if let Some(max) = f.max_distance {
        vals.retain(|raw| {
            raw["block_id"]
                .as_str()
                .and_then(|id| distances.get(id))
                .is_some_and(|distance| *distance <= max as f64)
        });
    }
    if sort == "nearest" {
        vals.sort_by(|a, b| {
            let da = a["block_id"]
                .as_str()
                .and_then(|id| distances.get(id))
                .copied()
                .unwrap_or(f64::MAX);
            let db = b["block_id"]
                .as_str()
                .and_then(|id| distances.get(id))
                .copied()
                .unwrap_or(f64::MAX);
            da.total_cmp(&db)
                .then_with(|| b["borrow_count"].as_i64().cmp(&a["borrow_count"].as_i64()))
        });
    }
    let page = f.page.unwrap_or(1).max(1);
    let limit = f.limit.unwrap_or(24).clamp(1, 48);
    let total = vals.len();
    let page_vals = vals
        .drain(((page - 1) * limit).min(total)..((page - 1) * limit + limit).min(total))
        .map(|mut raw| {
            let distance = raw["block_id"]
                .as_str()
                .and_then(|id| distances.get(id))
                .copied();
            raw["distance_m"] = distance.map(|d| json!(d)).unwrap_or(Value::Null);
            public_item(
                &raw,
                viewer.as_ref(),
                vec![raw["category_name"].as_str().unwrap_or_default().to_owned()],
                distance,
            )
        })
        .collect::<Vec<_>>();
    Ok(Json(
        json!({"items":page_vals,"total":total,"page":page,"limit":limit,"has_more":page*limit<total,"applied":{"sort":sort,"max_distance":f.max_distance,"from_block":viewer.and_then(|v|v.block_id)}}),
    ))
}
pub(crate) async fn item_detail(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Extension(user): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    let p = pool(&state)?;
    let sql = format!("{ITEM_SELECT} WHERE i.id=$1");
    let raw: Value = sqlx::query(AssertSqlSafe(sql.as_str()))
        .bind(&id)
        .fetch_optional(p)
        .await?
        .ok_or_else(|| AppError::not_found("Barang tidak ditemukan."))?
        .get("item");
    let owner = user.as_ref().is_some_and(|u| raw["owner_id"] == u.id);
    let admin = user.as_ref().is_some_and(|u| u.role == "admin");
    if raw["moderation_status"] != "active" && !owner && !admin {
        return Err(AppError::not_found("Barang tidak tersedia untuk publik."));
    }
    sqlx::query("UPDATE items SET view_count=view_count+1 WHERE id=$1")
        .bind(&id)
        .execute(p)
        .await?;
    let mut raw = raw;
    raw["view_count"] = json!(raw["view_count"].as_i64().unwrap_or(0) + 1);
    let mut item = public_item(
        &raw,
        user.as_ref(),
        vec![raw["category_name"].as_str().unwrap_or_default().to_owned()],
        None,
    );
    let active=sqlx::query("SELECT l.id,l.start_date,l.end_date,u.name borrower_name FROM loans l JOIN users u ON u.id=l.borrower_id WHERE l.item_id=$1 AND l.status='active' LIMIT 1").bind(&id).fetch_optional(p).await?;
    let entries=sqlx::query("SELECT q.position,q.status,u.name,b.name block_name,q.joined_at FROM queue_entries q JOIN users u ON u.id=q.user_id LEFT JOIN blocks b ON b.id=u.block_id WHERE q.item_id=$1 AND q.status IN ('waiting','next','ready') ORDER BY q.position").bind(&id).fetch_all(p).await?;
    item["active_loan"]=active.map(|r|json!({"id":r.get::<String,_>("id"),"borrower_name":r.get::<String,_>("borrower_name"),"start_date":r.get::<String,_>("start_date"),"end_date":r.get::<String,_>("end_date"),"is_overdue":r.get::<String,_>("end_date")<chrono::Utc::now().format("%Y-%m-%d").to_string()})).unwrap_or(Value::Null);
    item["queue"] = json!({"count":entries.len(),"entries":entries.into_iter().map(|r|json!({"position":r.get::<i32,_>("position"),"status":r.get::<String,_>("status"),"name":r.get::<String,_>("name"),"block_name":r.get::<Option<String>,_>("block_name"),"joined_at":r.get::<String,_>("joined_at")})).collect::<Vec<_>>()});
    item["can_manage"] = json!(owner);
    item["is_admin_view"] = json!(admin);
    let similar_sql=format!("{ITEM_SELECT} WHERE i.moderation_status='active' AND i.availability='available' AND i.id<>$1 AND i.category_id IN (WITH RECURSIVE d(id) AS (SELECT id FROM categories WHERE id=$2 UNION ALL SELECT c.id FROM categories c JOIN d ON c.parent_id=d.id) SELECT id FROM d) ORDER BY i.borrow_count DESC LIMIT 6");
    let similar_rows = sqlx::query(AssertSqlSafe(similar_sql.as_str()))
        .bind(&id)
        .bind(raw["category_root_id"].as_str().unwrap_or_default())
        .fetch_all(p)
        .await?;
    item["similar"] = json!(similar_rows
        .into_iter()
        .map(|r| {
            let similar: Value = r.get("item");
            let path = similar["category_path"]
                .as_array()
                .map(|a| {
                    a.iter()
                        .filter_map(Value::as_str)
                        .map(str::to_owned)
                        .collect()
                })
                .unwrap_or_default();
            public_item(&similar, user.as_ref(), path, None)
        })
        .take(3)
        .collect::<Vec<_>>());
    Ok(Json(json!({"item":item})))
}
pub(crate) async fn item_queue(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Extension(viewer): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    let p = pool(&state)?;
    let item = sqlx::query("SELECT id,name,availability,owner_id FROM items WHERE id=$1")
        .bind(&id)
        .fetch_optional(p)
        .await?
        .ok_or_else(|| AppError::not_found("Barang tidak ditemukan."))?;
    let active = sqlx::query("SELECT end_date FROM loans WHERE item_id=$1 AND status='active'")
        .bind(&id)
        .fetch_optional(p)
        .await?;
    let rows=sqlx::query("SELECT q.id,q.position,q.status,q.user_id,q.request_id,q.joined_at,r.start_date,r.end_date,u.name user_name,u.avatar_url,u.rating,u.review_count,u.block_id,b.name block_name FROM queue_entries q JOIN users u ON u.id=q.user_id JOIN borrow_requests r ON r.id=q.request_id LEFT JOIN blocks b ON b.id=u.block_id WHERE q.item_id=$1 AND q.status IN ('waiting','next','ready') ORDER BY q.position")
        .bind(&id).fetch_all(p).await?;
    let owner_id: String = item.get("owner_id");
    let can_manage = viewer
        .as_ref()
        .is_some_and(|u| u.id == owner_id || u.role == "admin");
    let availability: String = item.get("availability");
    let entries=rows.into_iter().map(|r| {
        let user_id:String=r.get("user_id");
        json!({"id":r.get::<String,_>("id"),"position":r.get::<i32,_>("position"),"status":r.get::<String,_>("status"),
            "user":{"id":user_id,"name":r.get::<String,_>("user_name"),"avatar_url":r.get::<Option<String>,_>("avatar_url"),
                "rating":r.get::<f64,_>("rating"),"review_count":r.get::<i32,_>("review_count"),"block_id":r.get::<Option<String>,_>("block_id"),"block_name":r.get::<Option<String>,_>("block_name")},
            "start_date":r.get::<String,_>("start_date"),"end_date":r.get::<String,_>("end_date"),
            "request_id":r.get::<String,_>("request_id"),"is_me":viewer.as_ref().is_some_and(|u|u.id==user_id),"joined_at":r.get::<String,_>("joined_at")})
    }).collect::<Vec<_>>();
    Ok(Json(
        json!({"item":{"id":item.get::<String,_>("id"),"name":item.get::<String,_>("name"),"availability":availability},
        "estimated_available":active.map(|r|r.get::<String,_>("end_date")).or_else(||(availability=="available").then(||chrono::Utc::now().format("%Y-%m-%d").to_string())),
        "can_manage":can_manage,"entries":entries}),
    ))
}
