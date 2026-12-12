"use strict";

// Adds the visual-editor source attributes (the same contract as
// vite-plugin-enter-dev's Babel plugin) to JSX host and component elements.
// Only attributes are inserted; the rest of the module text is untouched so
// SWC still owns TypeScript/JSX compilation and line numbers stay stable.

const { parse } = require("@babel/parser");
const MagicString = require("magic-string");

const THREE_LIBRARIES = new Set([
  "@react-three/fiber",
  "@react-three/drei",
  "@react-three/postprocessing",
  "three",
]);

// Intrinsic react-three-fiber elements; tagging them breaks the renderer.
const THREE_FIBER_ELEMENTS = new Set(
  (
    "object3D audioListener positionalAudio mesh batchedMesh instancedMesh scene sprite lOD skinnedMesh skeleton bone " +
    "lineSegments lineLoop points group camera perspectiveCamera orthographicCamera cubeCamera arrayCamera " +
    "instancedBufferGeometry bufferGeometry boxBufferGeometry circleBufferGeometry coneBufferGeometry cylinderBufferGeometry " +
    "dodecahedronBufferGeometry extrudeBufferGeometry icosahedronBufferGeometry latheBufferGeometry octahedronBufferGeometry " +
    "planeBufferGeometry polyhedronBufferGeometry ringBufferGeometry shapeBufferGeometry sphereBufferGeometry " +
    "tetrahedronBufferGeometry torusBufferGeometry torusKnotBufferGeometry tubeBufferGeometry wireframeGeometry " +
    "tetrahedronGeometry octahedronGeometry icosahedronGeometry dodecahedronGeometry polyhedronGeometry tubeGeometry " +
    "torusKnotGeometry torusGeometry sphereGeometry ringGeometry planeGeometry latheGeometry shapeGeometry extrudeGeometry " +
    "edgesGeometry coneGeometry cylinderGeometry circleGeometry boxGeometry capsuleGeometry material shadowMaterial " +
    "spriteMaterial rawShaderMaterial shaderMaterial pointsMaterial meshPhysicalMaterial meshStandardMaterial " +
    "meshPhongMaterial meshToonMaterial meshNormalMaterial meshLambertMaterial meshDepthMaterial meshDistanceMaterial " +
    "meshBasicMaterial meshMatcapMaterial lineDashedMaterial lineBasicMaterial primitive light spotLightShadow spotLight " +
    "pointLight rectAreaLight hemisphereLight directionalLightShadow directionalLight ambientLight lightShadow " +
    "ambientLightProbe hemisphereLightProbe lightProbe spotLightHelper skeletonHelper pointLightHelper " +
    "hemisphereLightHelper gridHelper polarGridHelper directionalLightHelper cameraHelper boxHelper box3Helper " +
    "planeHelper arrowHelper axesHelper texture videoTexture dataTexture dataTexture3D compressedTexture cubeTexture " +
    "canvasTexture depthTexture raycaster vector2 vector3 vector4 euler matrix3 matrix4 quaternion bufferAttribute " +
    "float16BufferAttribute float32BufferAttribute float64BufferAttribute int8BufferAttribute int16BufferAttribute " +
    "int32BufferAttribute uint8BufferAttribute uint16BufferAttribute uint32BufferAttribute instancedBufferAttribute " +
    "color fog fogExp2 shape colorShiftMaterial"
  ).split(" "),
);

// Document-level tags and fragments never become selectable preview nodes.
const SKIPPED_ELEMENTS = new Set([
  "html",
  "head",
  "title",
  "meta",
  "link",
  "script",
  "style",
  "noscript",
  "base",
  "Fragment",
  "React.Fragment",
  "Script",
]);

function elementName(node) {
  if (!node) return "unknown";
  if (node.type === "JSXIdentifier") return node.name;
  if (node.type === "JSXMemberExpression") return `${elementName(node.object)}.${node.property.name}`;
  if (node.type === "JSXNamespacedName") return `${node.namespace.name}:${node.name.name}`;
  return "unknown";
}

function relativeSourcePath(filename) {
  return filename.replace(/\\/g, "/").replace(/^.*\/src\//, "src/");
}

function parserPlugins(filename) {
  if (/\.tsx$/.test(filename)) return ["jsx", "typescript"];
  if (/\.ts$/.test(filename)) return ["typescript"];
  return ["jsx"];
}

function walk(node, visit, parent) {
  if (!node || typeof node.type !== "string") return;
  visit(node, parent);
  for (const key of Object.keys(node)) {
    if (key === "loc" || key === "start" || key === "end" || key === "extra" || key.endsWith("Comments")) continue;
    const value = node[key];
    if (Array.isArray(value)) {
      for (const child of value) {
        if (child && typeof child.type === "string") walk(child, visit, node);
      }
    } else if (value && typeof value.type === "string") {
      walk(value, visit, node);
    }
  }
}

function attribute(name, value) {
  return ` ${name}={${JSON.stringify(value)}}`;
}

/**
 * Returns { code, map } with source attributes inserted, or null when the
 * module has nothing to annotate or cannot be parsed (the compiler then
 * reports the real syntax error on the untouched source).
 */
function annotate(code, filename) {
  if (!code.includes("<")) return null;

  let ast;
  try {
    ast = parse(code, {
      sourceType: "module",
      plugins: parserPlugins(filename),
      errorRecovery: false,
    });
  } catch {
    return null;
  }

  const threeElements = new Set();
  const threeNamespaces = new Set();
  for (const statement of ast.program.body) {
    if (statement.type !== "ImportDeclaration" || !THREE_LIBRARIES.has(statement.source.value)) continue;
    for (const specifier of statement.specifiers) {
      if (specifier.type === "ImportSpecifier") threeElements.add(specifier.local.name);
      if (specifier.type === "ImportNamespaceSpecifier") threeNamespaces.add(specifier.local.name);
    }
  }

  const fileName = relativeSourcePath(filename);
  const output = new MagicString(code);
  let changed = false;

  walk(ast.program, (node, parent) => {
    if (node.type !== "JSXElement" || !node.loc) return;
    const opening = node.openingElement;
    const type = elementName(opening.name);
    if (SKIPPED_ELEMENTS.has(type) || THREE_FIBER_ELEMENTS.has(type) || threeElements.has(type)) return;
    if (type.includes(".") && threeNamespaces.has(type.split(".")[0])) return;
    if (opening.attributes.some((attr) => attr.type === "JSXAttribute" && attr.name?.name === "data-source-location")) return;

    const start = node.loc.start;
    const end = node.loc.end;
    const column = start.column + 1;
    const info = {
      fileName,
      lineNumber: start.line,
      columnNumber: column,
      endLine: end?.line ?? start.line,
      endColumn: end ? end.column + 1 : column,
      elementType: type,
      tagName: type.toLowerCase(),
      attributes: opening.attributes
        .filter((attr) => attr.type === "JSXAttribute" && attr.name)
        .map((attr) => ({
          name: elementName(attr.name),
          hasValue: !!attr.value,
          line: attr.loc?.start?.line,
          column: attr.loc?.start?.column,
        })),
      hasChildren: node.children.length > 0,
      parentElement: parent?.type === "JSXElement" ? elementName(parent.openingElement.name) : null,
    };

    const insertAt = (opening.typeArguments ?? opening.typeParameters ?? opening.name).end;
    output.appendLeft(
      insertAt,
      attribute("data-source-location", `${fileName}:${start.line}:${column}`) +
        attribute("data-source-stack", JSON.stringify(info)) +
        attribute("data-element-type", type) +
        attribute("data-line-number", String(start.line)) +
        attribute("data-real-file", fileName) +
        attribute("data-real-line", String(start.line)) +
        attribute("data-real-column", String(column)) +
        attribute("data-injected-source", "enter-next"),
    );
    changed = true;
  });

  if (!changed) return null;

  return {
    code: output.toString(),
    map: output.generateMap({ source: filename, includeContent: true, hires: true }),
  };
}

module.exports = { annotate, relativeSourcePath };
