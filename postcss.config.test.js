import assert from 'node:assert/strict';
import config from './postcss.config.cjs';
import postcss from 'postcss';
import { test } from 'node:test';

const processCss = (css) => postcss(config.plugins).process(css, { from: undefined }).root;

test('dark selectors preserve functional pseudo-classes and top-level selector lists', () => {
  const selector = ".one:is(a, button):where(:not(:disabled, [aria-disabled='true'])):hover::after";
  const root = processCss(`${selector}, .two:hover { background-color: #fff }`);
  assert.deepEqual(root.nodes[1].selectors, [
    `html[data-theme='dark'] ${selector}`,
    "html[data-theme='dark'] .two:hover",
  ]);
  assert.equal(root.nodes[0].nodes[0].value, '#fff');
  assert.equal(root.nodes[1].nodes[0].value, '#1a1d21');
});

test('CSS variable names are not literal colors; actual named fallback colors still adapt', () => {
  const nodes = processCss(
    '.icon { color: var(--dark-white, white); border-color: var(--black-border) }',
  ).nodes;
  assert.equal(nodes[0].nodes[0].value, 'var(--dark-white, white)');
  assert.equal(nodes[1].nodes.length, 1);
  assert.equal(nodes[1].nodes[0].value, 'var(--dark-white, #f2f4f6)');
});

test('hover tokens compete with themed rest declarations without recoloring arbitrary variables', () => {
  const nodes = processCss(
    '@media (hover: hover) { .cta:hover { background-color: var(--control-hover-primary); color: var(--ordinary-text) } }',
  ).nodes[0].nodes;
  assert.equal(nodes[1].selector, "html[data-theme='dark'] .cta:hover");
  assert.equal(nodes[1].nodes.length, 1);
  assert.equal(nodes[1].nodes[0].value, 'var(--control-hover-primary)');
});
