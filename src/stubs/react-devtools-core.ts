// Ink dynamically imports react-devtools-core only when DEV=true, but
// esbuild would hoist that import to the top of the bundle and crash
// the trainer when the package is absent. Aliasing it to this no-op
// stub keeps the bundle self-contained; React DevTools debugging is
// not something the shipped trainer offers.
export default {
  initialize(): void {},
  connectToDevTools(): void {},
};
