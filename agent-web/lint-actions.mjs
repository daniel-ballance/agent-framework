import { readFileSync, readdirSync } from "node:fs";
import { parseSync, Visitor } from "vite";

function directActions(source) {
  const file = parseSync("block.tsx", source);
  if (file.errors.length) throw new Error(file.errors[0].message);
  const violations = [];
  new Visitor({
    CallExpression(node) {
      const callee = node.callee;
      const name = callee.type === "MemberExpression" ? callee.property : callee;
      if (
        name.type !== "Identifier" ||
        !["act", "runAction", "call", "request"].includes(name.name)
      )
        return;
      const first = node.arguments[0];
      if (first?.type === "Literal" && typeof first.value === "string")
        violations.push(first.value);
      if (first?.type === "TemplateLiteral" && !first.expressions.length)
        violations.push(first.quasis[0].value.raw);
    },
  }).visit(file.program);
  return violations;
}

const directory = "src/catalog/";
const paths =
  process.argv[2] === "-"
    ? ["-"]
    : readdirSync(directory, { recursive: true }).filter(
        (path) => /\.tsx?$/.test(path) && !path.includes(".test."),
      );
for (const path of paths) {
  const source = readFileSync(path === "-" ? 0 : directory + path, "utf8");
  for (const name of directActions(source)) {
    process.stderr.write(
      directory + path + ": use a catalog action or form binding for " + name + "\n",
    );
    process.exitCode = 1;
  }
}
