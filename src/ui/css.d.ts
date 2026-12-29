/** A stylesheet's text (scripts/build-ui.mjs: esbuild's « text » loader). */
declare module '*.css' {
  const css: string;
  export default css;
}
