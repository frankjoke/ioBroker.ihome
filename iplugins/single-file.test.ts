import { expect, it } from "vitest";
import { inlineHtml } from "./single-file";

it("inlines the entry JS and CSS and removes modulepreload", () => {
  const html = `<!doctype html><base href="../"><script type="module" crossorigin src="./assets/index-abc.js"></script><link rel="stylesheet" href="./assets/index-abc.css"><link rel="modulepreload" href="./assets/index-abc.js">`;
  const result = inlineHtml(html, [
    { fileName: "assets/index-abc.js", code: "console.log(1)" },
    { fileName: "assets/index-abc.css", css: "body{color:red}" },
  ]);
  expect(result).toContain('<script type="module">console.log(1)</script>');
  expect(result).toContain("<style>body{color:red}</style>");
  expect(result).not.toContain("assets/index-abc");
  expect(result).not.toContain("modulepreload");
  expect(result).toContain('<base href="../">');
});

it("leaves external font links alone", () => {
  const html = '<link rel="stylesheet" href="https://fonts.googleapis.com/x">';
  expect(
    inlineHtml(html, [
      { fileName: "assets/index-abc.js", code: "0" },
      { fileName: "assets/index-abc.css", css: "0" },
    ]),
  ).toBe(html);
});

it("rejects Vite's dynamic-import preload placeholder", () => {
  expect(() =>
    inlineHtml('<script type="module" src="./index.js"></script>', [
      { fileName: "index.js", code: "const x = __VITE_PRELOAD__;" },
    ]),
  ).toThrow(/__VITE_PRELOAD__/);
});

it("keeps dollar replacement patterns in the inlined code literal", () => {
  const code = 'const before = `$`; const match = "$&";';
  const result = inlineHtml(
    '<script type="module" src="./index.js"></script>',
    [{ fileName: "index.js", code }],
  );
  expect(result).toContain(code);
  expect(result).not.toContain("<!doctype html>");
});
