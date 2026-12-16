"""Static Python import bindings, their uses and local definitions for the reader.

The partitioner owns dependency resolution. This index only explains that graph.
No modules from the analyzed project are loaded or executed.
"""
import ast


def _chain(node):
    parts = []
    while isinstance(node, ast.Attribute):
        parts.append(node.attr)
        node = node.value
    if not isinstance(node, ast.Name):
        return None
    return [node.id, *reversed(parts)]


class _Index(ast.NodeVisitor):
    def __init__(self, resolved):
        self.resolved = resolved
        self.imports = []
        self.symbols = []
        self.scopes = [{}]
        self.parents = []
        self.stack = []
        self.dotted_roots = set()

    def visit(self, node):
        self.stack.append(node)
        super().visit(node)
        self.stack.pop()

    def _bind(self, stmt, alias):
        target, is_module = self.resolved.get(alias, (None, isinstance(stmt, ast.Import)))
        if isinstance(stmt, ast.Import):
            module = alias.name
        else:
            module = "." * stmt.level + (stmt.module or "")
            if is_module:
                module += ("." if stmt.module else "") + alias.name
        bound = alias.asname or alias.name
        item = dict(module=module, target=target, name=alias.name, alias=bound,
                    line=stmt.lineno, end=stmt.end_lineno, isModule=is_module, uses=[])
        self.imports.append(item)
        if bound != "*":
            if "." in bound:
                self.dotted_roots.add(bound.partition(".")[0])
            else:
                self._shadow(bound)
            self.scopes[-1][bound] = (item, is_module)

    def visit_For(self, node):
        self.visit(node.iter)
        self.visit(node.target)
        for stmt in [*node.body, *node.orelse]:
            self.visit(stmt)

    visit_AsyncFor = visit_For

    def visit_ExceptHandler(self, node):
        if node.type:
            self.visit(node.type)
        if node.name:
            self._shadow(node.name)
        for stmt in node.body:
            self.visit(stmt)

    def visit_Import(self, node):
        for alias in node.names:
            self._bind(node, alias)

    visit_ImportFrom = visit_Import

    def _shadow(self, name):
        scope = self.scopes[-1]
        if name in self.dotted_roots:
            for key in list(scope):
                if key.startswith(name + "."):
                    del scope[key]
        if name in self.dotted_roots or any(name in outer for outer in self.scopes):
            scope[name] = None

    def _definition(self, node, kind):
        name = ".".join([*(p["name"] for p in self.parents), node.name])
        self.symbols.append(dict(name=name, kind=kind, line=node.lineno, end=node.end_lineno))
        for decorator in node.decorator_list:
            self.visit(decorator)
        if kind == "class":
            for part in [*node.bases, *node.keywords]:
                self.visit(part)
        else:
            self.visit(node.args)
            if node.returns:
                self.visit(node.returns)
        self._shadow(node.name)
        self.parents.append(dict(name=node.name, line=node.lineno, kind=kind))
        self.scopes.append({})
        if kind != "class":
            self._parameters(node.args)
        for child in node.body:
            self.visit(child)
        self.scopes.pop()
        self.parents.pop()

    def _parameters(self, args):
        for arg in [*args.posonlyargs, *args.args, *args.kwonlyargs, args.vararg, args.kwarg]:
            if arg:
                self._shadow(arg.arg)

    def visit_Lambda(self, node):
        self.visit(node.args)
        self.scopes.append({})
        self._parameters(node.args)
        self.visit(node.body)
        self.scopes.pop()

    def visit_FunctionDef(self, node):
        self._definition(node, "function")

    visit_AsyncFunctionDef = visit_FunctionDef

    def visit_ClassDef(self, node):
        self._definition(node, "class")

    def visit_Assign(self, node):
        self.visit(node.value)
        for target in node.targets:
            self.visit(target)

    def visit_AnnAssign(self, node):
        self.visit(node.annotation)
        if node.value:
            self.visit(node.value)
        self.visit(node.target)

    def visit_Name(self, node):
        if isinstance(node.ctx, ast.Store):
            if not self.parents and len(self.scopes) == 1:
                self.symbols.append(dict(name=node.id, kind="value", line=node.lineno, end=node.lineno))
            self._shadow(node.id)
        elif isinstance(node.ctx, ast.Load):
            self._use(node, [node.id])

    def visit_Attribute(self, node):
        chain = _chain(node)
        if chain and isinstance(node.ctx, ast.Load):
            self._use(node, chain)
        else:
            self.generic_visit(node)

    def _use(self, node, parts):
        for scope in reversed(self.scopes):
            for length in range(len(parts), 0, -1):
                binding = ".".join(parts[:length])
                if binding not in scope:
                    continue
                found = scope[binding]
                if not found:
                    return
                item, module = found
                target = parts[length:] if module else [item["name"], *parts[length:]]
                parent = self.stack[-2]
                called = isinstance(parent, ast.Call) and parent.func is node
                owner = self.parents[-1] if self.parents else {}
                item["uses"].append(dict(
                    line=node.lineno, end=node.end_lineno, expr=".".join(parts),
                    startByte=node.col_offset, endByte=node.end_col_offset,
                    symbol=".".join(target), kind="call" if called else "read",
                    owner=owner.get("name"), ownerLine=owner.get("line")
                ))
                return

    def _comprehension(self, node):
        self.scopes.append({})
        for clause in node.generators:
            self.visit(clause.iter)
            self.visit(clause.target)
            for cond in clause.ifs:
                self.visit(cond)
        if isinstance(node, ast.DictComp):
            self.visit(node.key)
            self.visit(node.value)
        else:
            self.visit(node.elt)
        self.scopes.pop()

    visit_ListComp = visit_SetComp = visit_DictComp = visit_GeneratorExp = _comprehension


def index_tree(tree, resolved):
    index = _Index(resolved)
    index.visit(tree)
    return dict(symbols=index.symbols, imports=index.imports)
