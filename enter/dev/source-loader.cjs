"use strict";

// Turbopack/webpack loader: annotates project JSX with visual-editor source
// attributes. Registered by enter/next.mjs for dev and preview builds only.

const { annotate } = require("./source-annotate.cjs");

module.exports = function enterSourceLoader(source, inputMap) {
  const callback = this.async();
  const filename = this.resourcePath || "";

  if (!/[\\/]src[\\/]/.test(filename) || /[\\/]node_modules[\\/]/.test(filename)) {
    callback(null, source, inputMap);
    return;
  }

  let result = null;
  try {
    result = annotate(source, filename);
  } catch {
    result = null;
  }

  if (!result) {
    callback(null, source, inputMap);
    return;
  }

  callback(null, result.code, result.map);
};
