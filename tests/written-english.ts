/**
 * Finds English text written straight into a customer file, for the language tests. It
 * reads the file with the TypeScript parser, so it sees what the page would draw:
 *
 *  - text between tags, with or without {expressions} beside it, punctuation or entities;
 *  - the value of aria-label, title, alt and placeholder, of any length;
 *  - quoted text in single quotes, double quotes or backticks (with or without ${...}) that
 *    reads as words: three or more words, or two or more words that each start with a capital.
 *
 * It ignores comments, console.* calls, class lists, import paths, object keys, directives
 * and the type positions of a string. It cannot find: a single word in quotes, a sentence
 * put together from pieces at run time, or text that arrives from another file or from the
 * database (those are covered by the lookups and by the checklist, not by this check).
 */
import ts from "typescript";

const SPOKEN_ATTRIBUTES = new Set(["aria-label", "title", "alt", "placeholder"]);
const CLASS_ATTRIBUTES = new Set(["className", "class"]);

function hasWord(text: string): boolean {
  return /[A-Za-z]{3,}/.test(text);
}

function looksLikeClassList(text: string): boolean {
  const tokens = text.split(/\s+/).filter(Boolean);
  const utility = tokens.filter((token) => /^[!a-z0-9[\]().%/#:_-]*[-:[][!a-z0-9[\]().%/#:_,-]*$/.test(token));
  return utility.length >= 2 || (tokens.length <= 2 && utility.length >= 1);
}

function readsAsWords(text: string): boolean {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean || looksLikeClassList(clean)) return false;
  if (/^(https?:|mailto:|\/|\.\/|@\/|#)/.test(clean)) return false;
  const words = clean.split(" ").filter((word) => /^[("“'‘]?[A-Za-z][A-Za-z'’&-]*[.,!?;:)"”'’…]*$/.test(word));
  if (words.length >= 3) return true;
  const capitals = words.filter((word) => /^[("“'‘]?[A-Z]/.test(word));
  return capitals.length >= 2;
}

function insideConsoleCall(node: ts.Node): boolean {
  for (let at: ts.Node | undefined = node.parent; at; at = at.parent) {
    if (ts.isCallExpression(at) && /^console\./.test(at.expression.getText())) return true;
  }
  return false;
}

function attributeName(node: ts.Node): string | null {
  for (let at: ts.Node | undefined = node.parent; at; at = at.parent) {
    if (ts.isJsxAttribute(at)) return at.name.getText();
    if (ts.isJsxElement(at) || ts.isJsxFragment(at) || ts.isJsxSelfClosingElement(at)) {
      // An expression inside an element's children is not an attribute value.
      if (!ts.isJsxSelfClosingElement(at)) return null;
    }
  }
  return null;
}

export function englishWrittenIn(source: string, fileName = "file.tsx"): string[] {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isJsxText(node)) {
      const text = node.getText().replace(/&[a-z]+;|&#\d+;/gi, " ").replace(/\s+/g, " ").trim();
      if (hasWord(text)) found.push(text);
    } else if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateExpression(node)
    ) {
      const text = ts.isTemplateExpression(node)
        ? [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join(" … ")
        : node.text;
      const parent = node.parent;
      const skipped =
        ts.isImportDeclaration(parent) ||
        ts.isExportDeclaration(parent) ||
        ts.isLiteralTypeNode(parent) ||
        (ts.isPropertyAssignment(parent) && parent.name === node) ||
        (ts.isExpressionStatement(parent) && ts.isSourceFile(parent.parent)) ||
        insideConsoleCall(node);
      if (!skipped) {
        const attribute = attributeName(node);
        if (attribute && CLASS_ATTRIBUTES.has(attribute)) {
          // A class list, whatever it looks like.
        } else if (attribute && SPOKEN_ATTRIBUTES.has(attribute)) {
          if (hasWord(text)) found.push(text.replace(/\s+/g, " ").trim());
        } else if (readsAsWords(text)) {
          found.push(text.replace(/\s+/g, " ").trim());
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}
