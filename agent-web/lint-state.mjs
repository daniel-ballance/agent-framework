// A renderer may hold a value only where the agent is told about it.
// The rules cover src/catalog and every module a renderer pulls in from the shell.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { parseSync, Visitor } from "vite";

const ROOT = "src";
const CATALOG = join(ROOT, "catalog");
// The one module that wraps React state. Everything else goes through it.
const HOOKS = join(CATALOG, "state.ts");
const GALLERY = join(CATALOG, "gallery.ts");
// Framework-free code and styles cannot hold component state.
const INERT = [join(ROOT, "lib"), join(ROOT, "styles")];
// The names a renderer may read from the shell. The shell owns that state and
// sends the selections it holds with each turn (see Cursor in agent_core/agent.py).
// Any other shell module a renderer imports is checked as a renderer.
// useLightDismiss tracks one pointer press between two DOM events.
const SHELL = {
  [join(ROOT, "ApplicationContext.ts")]: ["ApplicationContext"],
  [join(ROOT, "LabContext.ts")]: ["LabContext", "filterSummary"],
  [join(ROOT, "Modes.tsx")]: ["Experience"],
  [join(ROOT, "Study.tsx")]: ["task"],
  [join(ROOT, "useLightDismiss.ts")]: ["useLightDismiss"],
};
const PACKAGES = ["react", "zod", "lucide-react", "@a2ui/react", "@a2ui/web_core"];
const HOLDERS = [
  "useState",
  "useReducer",
  "useSyncExternalStore",
  "useOptimistic",
  "useActionState",
  "Component",
  "PureComponent",
  "createRef",
];
const STORES = ["localStorage", "sessionStorage", "indexedDB", "cookieStore"];
const CONTROLS = ["input", "select", "textarea"];
const USE_SHARED = "useShared(block, name, initial) from catalog/state";

function parse(path, source) {
  const file = parseSync(path.endsWith(".ts") ? "block.ts" : "block.tsx", source);
  if (file.errors.length) throw new Error(path + ": " + file.errors[0].message);
  return file.program;
}

function literal(node) {
  return node?.type === "Literal" && typeof node.value === "string" ? node.value : undefined;
}

/** Rule violations, relative imports and `useShared` uses in one module. */
function inspect(path, source) {
  const program = parse(path, source);
  const issues = [];
  const line = (node) => source.slice(0, node.start).split("\n").length;
  const flag = (node, message) => issues.push(line(node) + ": " + message);
  const imports = [];
  const uses = [];
  for (const node of program.body) {
    const declaration = node.type === "ExportNamedDeclaration" ? node.declaration : node;
    if (declaration?.type === "VariableDeclaration" && declaration.kind !== "const")
      flag(node, "module-level " + declaration.kind + " holds state. Use " + USE_SHARED);
  }
  new Visitor({
    ImportDeclaration(node) {
      const from = node.source.value;
      if (node.importKind === "type") return;
      if (from.startsWith(".")) {
        const names = node.specifiers.map((specifier) => specifier.imported?.name);
        imports.push({ from, names, line: line(node) });
        return;
      }
      if (!PACKAGES.some((name) => from === name || from.startsWith(name + "/")))
        flag(node, "package " + from + " is not approved for renderers. Add it to lint-state");
      if (from !== "react") return;
      for (const specifier of node.specifiers) {
        if (specifier.type !== "ImportSpecifier") {
          flag(node, "import React hooks by name so each one can be checked");
        } else if (HOLDERS.includes(specifier.imported.name)) {
          flag(node, specifier.imported.name + " hides state from the agent. Use " + USE_SHARED);
        }
      }
    },
    ImportExpression(node) {
      flag(node, "dynamic import cannot be checked. Import the module statically");
    },
    ExportNamedDeclaration(node) {
      if (node.source) flag(node, "re-exports cannot be checked. Import what the block uses");
    },
    ExportAllDeclaration(node) {
      flag(node, "re-exports cannot be checked. Import what the block uses");
    },
    ClassDeclaration(node) {
      if (node.superClass) flag(node, "class components hold state. Use " + USE_SHARED);
    },
    CallExpression(node) {
      if (node.callee.type !== "Identifier") return;
      if (node.callee.name === "useRef") {
        const first = node.arguments[0];
        if (node.arguments.length !== 1 || first.type !== "Literal" || first.value !== null)
          flag(node, "useRef may only hold a DOM node, so start it with null");
      }
      if (node.callee.name === "useShared") {
        const block = literal(node.arguments[0]);
        const name = literal(node.arguments[1]);
        if (block === undefined || name === undefined)
          flag(node, "name the block and the state in useShared with string literals");
        else uses.push(block + "." + name);
      }
    },
    AssignmentExpression(node) {
      const target = node.left;
      if (
        target.type === "MemberExpression" &&
        !target.computed &&
        target.property.name === "current"
      )
        flag(node, "assigning to a ref hides state from the agent. Use " + USE_SHARED);
    },
    Identifier(node) {
      if (STORES.includes(node.name))
        flag(node, node.name + " hides state from the agent. Use " + USE_SHARED);
    },
    JSXOpeningElement(node) {
      const names = node.attributes.map((attribute) =>
        attribute.type === "JSXAttribute" ? attribute.name.name : undefined,
      );
      if (names.includes("contentEditable"))
        flag(node, "contentEditable keeps what a person typed in the DOM. Use a controlled field");
      if (node.name.type !== "JSXIdentifier" || !CONTROLS.includes(node.name.name)) return;
      if (!names.includes("value") && !names.includes("checked"))
        flag(
          node,
          `<${node.name.name}> keeps what a person entered in the DOM. ` +
            "Set value or checked from " +
            USE_SHARED,
        );
    },
  }).visit(program);
  return { issues, imports, uses };
}

function resolve(from, source) {
  const base = normalize(join(dirname(from), source));
  return [base, base + ".ts", base + ".tsx", join(base, "index.ts")].find(
    (path) => /\.[a-z]+$/.test(path) && existsSync(path),
  );
}

/** The `state` names each block declares in the gallery. */
function declared() {
  const names = [];
  new Visitor({
    VariableDeclarator(node) {
      if (node.id.name !== "GALLERY") return;
      let entries = node.init;
      while (entries.type !== "ObjectExpression") entries = entries.expression;
      for (const block of entries.properties) {
        if (block.type !== "Property" || block.value.type !== "ObjectExpression") continue;
        const state = block.value.properties.find((p) => p.key?.name === "state");
        for (const item of state?.value.properties ?? [])
          names.push(block.key.name + "." + item.key.name);
      }
    },
  }).visit(parse(GALLERY, readFileSync(GALLERY, "utf8")));
  return names;
}

/** One module's report lines, the state it holds and the helpers to check next. */
function check(path, source) {
  const { issues, imports, uses } = inspect(path, source);
  const lines = issues.map((issue) => path + ":" + issue);
  const next = [];
  for (const { from, names, line } of imports) {
    const target = resolve(path, from);
    if (!target) {
      lines.push(path + ":" + line + ": cannot resolve " + from);
    } else if (target in SHELL) {
      for (const name of names)
        if (!SHELL[target].includes(name))
          lines.push(
            `${path}:${line}: ${name ?? "the whole module"} from ${from} is not approved ` +
              "for renderers. Shell state is hidden from the agent unless a turn sends it",
          );
    } else if (!INERT.some((folder) => !relative(folder, target).startsWith(".."))) {
      // A helper outside the catalog renders inside a block, so it is one.
      next.push(target);
    }
  }
  return { lines, uses, next };
}

const report = [];
if (process.argv[2] === "-") {
  report.push(...check(join(CATALOG, "-"), readFileSync(0, "utf8")).lines);
} else {
  const queue = readdirSync(CATALOG, { recursive: true })
    .filter((path) => /\.tsx?$/.test(path) && !path.includes(".test."))
    .map((path) => join(CATALOG, path));
  const seen = new Set(queue);
  const used = new Set();
  for (const path of queue) {
    if (path === HOOKS) continue;
    const { lines, uses, next } = check(path, readFileSync(path, "utf8"));
    report.push(...lines);
    for (const use of uses) used.add(use);
    for (const target of next) {
      if (seen.has(target)) continue;
      seen.add(target);
      queue.push(target);
    }
  }
  const names = declared();
  for (const name of names)
    if (!used.has(name)) report.push(GALLERY + ": no renderer holds the declared state " + name);
  for (const name of used)
    if (!names.includes(name))
      report.push(GALLERY + ": declare " + name + " under state so the agent knows what it means");
}
for (const line of report) process.stderr.write(line + "\n");
if (report.length) process.exitCode = 1;
