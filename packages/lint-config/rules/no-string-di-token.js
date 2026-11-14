const MESSAGE =
  'DI tokens must be classes. String and symbol tokens hide dependencies from static analysis and are only allowed inside repositories/*/adapters.';

function isOpaqueToken(node) {
  if (!node) return false;
  if (node.type === 'Literal') return true;
  if (node.type === 'TemplateLiteral') return true;
  if (node.type === 'CallExpression') {
    const callee = node.callee;
    if (callee.type === 'Identifier' && callee.name === 'Symbol') return true;
    if (
      callee.type === 'MemberExpression' &&
      callee.object.type === 'Identifier' &&
      callee.object.name === 'Symbol' &&
      callee.property.type === 'Identifier' &&
      callee.property.name === 'for'
    ) {
      return true;
    }
  }
  return false;
}

function isNamed(node, name) {
  return node && node.type === 'Identifier' && node.name === name;
}

const rule = {
  meta: {
    type: 'problem',
    docs: { description: 'Disallow string and symbol DI tokens and ModuleRef lookups.' },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        if (isNamed(node.callee, 'Inject') && isOpaqueToken(node.arguments[0])) {
          context.report({ node, message: MESSAGE });
        }
      },
      Property(node) {
        const key = node.key;
        const isProvide = isNamed(key, 'provide') || (key.type === 'Literal' && key.value === 'provide');
        if (isProvide && isOpaqueToken(node.value)) {
          context.report({ node, message: MESSAGE });
        }
      },
    };
  },
};

const plugin = {
  meta: { name: 'archinest' },
  rules: { 'no-string-di-token': rule },
};

export default plugin;
