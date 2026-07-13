import moduleDirection from './module-direction.mjs';
import implementationOnlyModules from './implementation-only-modules.mjs';
import dataApiPurity from './data-api-purity.mjs';
import datasourceVisibility from './datasource-visibility.mjs';
import crossOwnerDataApi from './cross-owner-dataapi.mjs';
import transportFreePresentation from './transport-free-presentation.mjs';
import stabilityConfig from './stability-config.mjs';
import presentationFileShape from './presentation-file-shape.mjs';
import testPresence from './test-presence.mjs';
import noCreatedAtStart from './no-created-at-start.mjs';
import staleDocRefs from './stale-doc-refs.mjs';

// Ordered cheapest-signal-first. Every gate: { name, describe, run(root, config)
// → { ok: boolean, violations: string[] } }.
export const GATES = [
  moduleDirection,
  implementationOnlyModules,
  dataApiPurity,
  datasourceVisibility,
  crossOwnerDataApi,
  transportFreePresentation,
  stabilityConfig,
  presentationFileShape,
  testPresence,
  noCreatedAtStart,
  staleDocRefs,
];
