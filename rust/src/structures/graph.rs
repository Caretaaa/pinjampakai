use std::collections::{HashMap, HashSet, VecDeque};

#[derive(Clone, Debug, PartialEq)]
pub struct GraphEdge {
    pub id: String,
    pub meters: f64,
}
#[derive(Clone, Debug, PartialEq)]
pub struct GraphVisit {
    pub id: String,
    pub hops: usize,
    pub distance: f64,
    pub path: Vec<String>,
}
#[derive(Clone, Debug, PartialEq)]
pub struct GraphPath {
    pub distance: f64,
    pub path: Vec<String>,
}
#[derive(Clone, Debug, PartialEq)]
pub struct NearestBlock {
    pub id: String,
    pub distance: f64,
    pub hops: usize,
    pub path: Vec<String>,
}
#[derive(Clone, Debug, Default)]
pub struct BlockGraph {
    adjacency: HashMap<String, Vec<GraphEdge>>,
    order: Vec<String>,
}
impl BlockGraph {
    pub fn add_vertex(&mut self, id: &str) -> &mut Self {
        self.ensure(id);
        self
    }
    pub fn new(edges: Vec<(&str, &str, f64)>) -> Self {
        let mut graph = Self::default();
        for (a, b, w) in edges {
            graph.add_edge(a, b, w);
        }
        graph
    }
    fn ensure(&mut self, id: &str) {
        if !self.adjacency.contains_key(id) {
            self.adjacency.insert(id.to_owned(), Vec::new());
            self.order.push(id.to_owned());
        }
    }
    pub fn add_edge(&mut self, from: &str, to: &str, meters: f64) -> &mut Self {
        if !meters.is_finite() || meters <= 0.0 || from == to {
            return self;
        }
        self.ensure(from);
        self.ensure(to);
        for (source, target) in [(from, to), (to, from)] {
            let list = self.adjacency.get_mut(source).unwrap();
            if let Some(edge) = list.iter_mut().find(|edge| edge.id == target) {
                edge.meters = edge.meters.min(meters);
            } else {
                list.push(GraphEdge {
                    id: target.to_owned(),
                    meters,
                });
            }
        }
        self
    }
    pub fn vertices(&self) -> Vec<&str> {
        self.order.iter().map(String::as_str).collect()
    }
    pub fn neighbors(&self, id: &str) -> &[GraphEdge] {
        self.adjacency.get(id).map(Vec::as_slice).unwrap_or(&[])
    }
    pub fn bfs(&self, start: &str, max_hops: Option<usize>) -> Vec<GraphVisit> {
        if !self.adjacency.contains_key(start) {
            return Vec::new();
        }
        let mut seen = HashSet::from([start.to_owned()]);
        let mut q = VecDeque::from([GraphVisit {
            id: start.into(),
            hops: 0,
            distance: 0.0,
            path: vec![start.into()],
        }]);
        let mut result = Vec::new();
        while let Some(current) = q.pop_front() {
            if max_hops.is_some_and(|limit| current.hops >= limit) {
                continue;
            }
            for edge in self.neighbors(&current.id) {
                if seen.insert(edge.id.clone()) {
                    let mut path = current.path.clone();
                    path.push(edge.id.clone());
                    let next = GraphVisit {
                        id: edge.id.clone(),
                        hops: current.hops + 1,
                        distance: current.distance + edge.meters,
                        path,
                    };
                    q.push_back(next.clone());
                    result.push(next);
                }
            }
        }
        result
    }
    pub fn dijkstra(&self, start: &str) -> HashMap<String, GraphPath> {
        let mut result = HashMap::new();
        if !self.adjacency.contains_key(start) {
            return result;
        }
        let mut distances: HashMap<String, f64> = self
            .order
            .iter()
            .map(|v| (v.clone(), f64::INFINITY))
            .collect();
        distances.insert(start.into(), 0.0);
        let mut previous = HashMap::new();
        let mut visited = HashSet::new();
        loop {
            let current = self
                .order
                .iter()
                .filter(|v| !visited.contains(*v))
                .filter_map(|v| distances.get(v).map(|d| (v, d)))
                .min_by(|a, b| a.1.total_cmp(b.1))
                .filter(|(_, d)| d.is_finite())
                .map(|(v, _)| v.clone());
            let Some(current) = current else { break };
            visited.insert(current.clone());
            for edge in self.neighbors(&current) {
                if visited.contains(&edge.id) {
                    continue;
                }
                let candidate = distances[&current] + edge.meters;
                if candidate < distances[&edge.id] {
                    distances.insert(edge.id.clone(), candidate);
                    previous.insert(edge.id.clone(), current.clone());
                }
            }
        }
        for (id, distance) in distances {
            if !distance.is_finite() {
                continue;
            }
            let mut path = vec![id.clone()];
            let mut cursor = id.clone();
            while cursor != start {
                let Some(prev) = previous.get(&cursor) else {
                    break;
                };
                cursor = prev.clone();
                path.insert(0, cursor.clone());
            }
            result.insert(id, GraphPath { distance, path });
        }
        result
    }
    pub fn nearest_blocks(
        &self,
        start: &str,
        max_distance: Option<f64>,
        max_hops: Option<usize>,
    ) -> Vec<NearestBlock> {
        let hops: HashMap<String, usize> = self
            .bfs(start, None)
            .into_iter()
            .map(|r| (r.id, r.hops))
            .collect();
        let mut result: Vec<_> = self
            .dijkstra(start)
            .into_iter()
            .filter_map(|(id, path)| {
                if id == start || max_distance.is_some_and(|m| path.distance > m) {
                    return None;
                }
                let h = *hops.get(&id)?;
                if max_hops.is_some_and(|m| h > m) {
                    return None;
                }
                Some(NearestBlock {
                    id,
                    distance: path.distance,
                    hops: h,
                    path: path.path,
                })
            })
            .collect();
        result.sort_by(|a, b| a.distance.total_cmp(&b.distance));
        result
    }
    pub fn path_between(&self, a: &str, b: &str) -> Option<GraphPath> {
        self.dijkstra(a).remove(b)
    }
}
