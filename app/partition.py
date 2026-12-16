"""Partition files by uniform sparsity on their weighted, undirected import graph."""

from collections import deque


EXACT_LIMIT = 18


def _adjacency(names, edges):
    indices = {name: index for index, name in enumerate(names)}
    arcs = set()
    for edge in edges:
        source = indices.get(edge.get("source"))
        target = indices.get(edge.get("target"))
        if source is not None and target is not None and source != target:
            arcs.add((source, target))

    neighbours = [{} for _ in names]
    for source, target in arcs:
        neighbours[source][target] = neighbours[source].get(target, 0) + 1
        neighbours[target][source] = neighbours[target].get(source, 0) + 1
    return [sorted(row.items()) for row in neighbours]


def _components(adjacency):
    visited = set()
    components = []
    for start in range(len(adjacency)):
        if start in visited:
            continue
        component = []
        stack = [start]
        visited.add(start)
        while stack:
            node = stack.pop()
            component.append(node)
            for other, _ in adjacency[node]:
                if other not in visited:
                    visited.add(other)
                    stack.append(other)
        components.append(component)
    return components


def connected_components(nodes, edges):
    """Return components by decreasing size, breaking ties by file path."""
    names = sorted(set(nodes))
    components = _components(_adjacency(names, edges))
    components.sort(key=lambda component: (-len(component), min(component)))
    return [{names[index] for index in component} for component in components]


def _better(weight, demand, best_weight, best_demand):
    # Integer cross-products avoid rounding a strict improvement into a tie.
    difference = weight * best_demand - best_weight * demand
    return difference < 0 or (difference == 0 and demand > best_demand)


def _exact_cut(adjacency, degrees, balanced=False):
    count = len(adjacency)
    # An undirected edge has capacity one or two. Each mask contributes one unit.
    adjacent = [sum(1 << v for v, _ in row) for row in adjacency]
    mutual = [sum(1 << v for v, weight in row if weight == 2) for row in adjacency]
    best_mask = best_weight = best_demand = 0
    mask, weight, size = 0, 0, 0
    # Gray order moves one vertex per step. The last vertex stays in group B,
    # so complementary cuts occur exactly once.
    for step in range(1, 1 << (count - 1)):
        bit = step & -step
        node = bit.bit_length() - 1
        sign = -1 if mask & bit else 1
        internal = (adjacent[node] & mask).bit_count() + (mutual[node] & mask).bit_count()
        weight += sign * (degrees[node] - 2 * internal)
        size += sign
        mask ^= bit
        demand = size * (count - size)
        if balanced and abs(count - 2 * size) > 1:
            continue
        if not best_mask or _better(weight, demand, best_weight, best_demand):
            best_mask, best_weight, best_demand = mask, weight, demand
    return {i for i in range(count) if best_mask & (1 << i)}, best_weight


def balanced_groups(nodes, edges):
    """An exact comparison with the added constraint of nearly equal group sizes."""
    names = sorted(nodes)
    if not 2 <= len(names) <= EXACT_LIMIT:
        return None
    adjacency = _adjacency(names, edges)
    degrees = [sum(weight for _, weight in row) for row in adjacency]
    first, _ = _exact_cut(adjacency, degrees, balanced=True)
    return [[name for i, name in enumerate(names) if (i in first) == chosen]
            for chosen in (True, False)]


def path_certificate(nodes, edges):
    """Lower bound GL by routing one unit for each unordered pair.

    For any feasible distance, sum of all pair distances <= sum(load_e * d_e).
    The largest load/capacity therefore bounds the inverse objective. Keep
    the calculation rational and do not report a ratio on disconnected graphs.
    """
    names = sorted(nodes)
    count = len(names)
    if not 2 <= count <= 200:
        return None
    adjacency = _adjacency(names, edges)
    loads = {}
    for root in range(count - 1):
        parent = [-1] * count
        parent[root] = root
        order = [root]
        for u in order:
            for v, _ in adjacency[u]:
                if parent[v] < 0:
                    parent[v] = u
                    order.append(v)
        if len(order) != count:
            return None
        # Only destinations after root contribute, so each unordered pair is used once.
        totals = [int(i > root) for i in range(count)]
        for child in reversed(order[1:]):
            p = parent[child]
            key = tuple(sorted((child, p)))
            loads[key] = loads.get(key, 0) + totals[child]
            totals[p] += totals[child]
    routes = []
    peak = None
    for u, neighbors in enumerate(adjacency):
        for v, capacity in neighbors:
            if u >= v:
                continue
            load = loads[(u, v)]
            row = dict(source=names[u], target=names[v], capacity=capacity, load=load)
            if peak is None or load * peak["capacity"] > peak["load"] * capacity:
                peak = row
            routes.append(row)
    return {"numerator": peak["capacity"], "denominator": peak["load"],
            "routes": sorted(routes, key=lambda row: -row["load"] / row["capacity"])}


def _bfs_cut(adjacency, degrees):
    count = len(adjacency)
    # Prefer both central and peripheral starting points and sample the name order.
    # dict.fromkeys preserves the order when some of the choices coincide.
    roots = dict.fromkeys([
        degrees.index(min(degrees)), degrees.index(max(degrees)),
        0, count // 4, count // 2, 3 * count // 4, count - 1,
    ])
    best_order, best_size = [0], 1
    best_weight, best_demand = degrees[0], count - 1
    for start in roots:
        discovered, included = {start}, set()
        queue = deque([start])
        order = []
        weight = 0
        while queue:
            node = queue.popleft()
            internal = 0
            for other, capacity in adjacency[node]:
                if other in included:
                    internal += capacity
                if other not in discovered:
                    discovered.add(other)
                    queue.append(other)
            weight += degrees[node] - 2 * internal
            included.add(node)
            order.append(node)
            size = len(order)
            if size == count:
                break
            demand = size * (count - size)
            if _better(weight, demand, best_weight, best_demand):
                best_order, best_size = order, size
                best_weight, best_demand = weight, demand
    return set(best_order[:best_size]), best_weight


def recommend(nodes: list[str], edges: list[dict]) -> dict:
    """Return a deterministic candidate for minimum uniform sparsity.

    Each distinct in-scope directed (source, target) pair contributes one unit,
    independent of repeated imports, import locations or the input order.
    'score' is defined when 'demand' is positive. Fewer than two distinct nodes
    return an empty second group and a numeric placeholder score of zero.
    """
    names = sorted(set(nodes))
    count = len(names)
    if count < 2:
        return {
            "groups": [names, []], "cross_weight": 0, "demand": 0, "score": 0.0,
            "method": "无可行划分", "exact": False,
            "note": "至少需要两个文件才能形成两个非空集合，此时稀疏度无定义。",
        }

    adjacency = _adjacency(names, edges)
    components = _components(adjacency)
    if len(components) > 1:
        first, second = set(), set()
        for component in sorted(components, key=len, reverse=True):
            group = first if len(first) <= len(second) else second
            group.update(component)
        weight = 0
        method, exact = "连通分量分组", True
        note = "完整分量分放两组即可得到全局最优值 0。按分量大小分配，使两组文件数尽量接近。"
    else:
        degrees = [sum(weight for _, weight in row) for row in adjacency]
        if count <= EXACT_LIMIT:
            first, weight = _exact_cut(adjacency, degrees)
            method, exact = "穷举全部划分", True
            note = "固定一个文件的组别，逐一比较所有非平凡划分。稀疏度相同时优先选择点对数较多的划分。"
        else:
            first, weight = _bfs_cut(adjacency, degrees)
            method, exact = "多起点 BFS 扫描", False
            note = "从至多七个确定起点做广度优先遍历，选择各遍历前缀中稀疏度最低的划分。此值是全局最优值的上界。"
    groups = [
        [name for i, name in enumerate(names) if i in first],
        [name for i, name in enumerate(names) if i not in first],
    ]
    demand = len(groups[0]) * len(groups[1])
    return {
        "groups": groups, "cross_weight": weight, "demand": demand,
        "score": weight / demand, "method": method, "exact": exact, "note": note,
    }
