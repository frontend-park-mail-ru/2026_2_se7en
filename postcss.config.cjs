const COLOR_TOKEN = /#[\da-f]{3,8}\b|\brgba?\([^)]*\)|(?<![\w-])(?:white|black)(?![\w-])/gi;
const COLOR_PROPERTY =
  /^(?:color|background(?:-color)?|border(?:-(?:top|right|bottom|left))?(?:-color)?|outline(?:-color)?|fill|stroke|caret-color)$/;

/** Преобразует короткий или полный hex-цвет в компоненты RGB. */
function parseHex(token) {
  const hex = token.slice(1);
  const value =
    hex.length === 3
      ? hex
          .split('')
          .map((part) => part + part)
          .join('')
      : hex;
  if (value.length !== 6) return null;
  return [0, 2, 4].map((index) => Number.parseInt(value.slice(index, index + 2), 16));
}

/** Подбирает тёмный цвет по исходному цвету и CSS-свойству. */
function recolor(token, property) {
  const value = token.toLowerCase();
  const background = property.startsWith('background');
  const border = property.startsWith('border') || property.startsWith('outline');

  if (value.startsWith('rgba') || value.startsWith('rgb')) {
    if (background && /^rgba?\(\s*255\s*,\s*255\s*,\s*255\s*[,)]/.test(value)) {
      return value.replace(/255\s*,\s*255\s*,\s*255/, '36, 40, 46');
    }
    return token;
  }

  const rgb = parseHex(value === 'white' ? '#fff' : value === 'black' ? '#000' : value);
  if (!rgb) return token;
  const [red, green, blue] = rgb;
  const brightness = (red * 0.2126 + green * 0.7152 + blue * 0.0722) / 255;
  const blueAccent = blue > red + 55 && blue > green + 35;
  const redAccent = red > green * 1.3 && red > blue * 1.2;
  const greenAccent = green > red * 1.2 && green > blue * 1.1;

  if (border) {
    if (brightness > 0.72) return '#353b43';
    if (brightness < 0.2 && !redAccent && !greenAccent) return '#8299ae';
    return token;
  }
  if (background) {
    if (value === '#f9fafb') return '#111315';
    if (brightness > 0.96) return '#1a1d21';
    if (brightness > 0.88) return blueAccent ? '#27333f' : '#24282e';
    if (brightness > 0.72) return '#2b343e';
    if (brightness < 0.2 && !redAccent && !greenAccent) return '#365f8c';
    return token;
  }
  if (brightness > 0.88) return '#f2f4f6';
  if (redAccent || greenAccent) return token;
  if (blueAccent && brightness > 0.24) return '#8dbcf5';
  if (brightness < 0.32) return '#edf1f5';
  if (brightness < 0.68) return '#bac4ce';
  return '#9eacba';
}

module.exports = {
  plugins: [
    {
      postcssPlugin: 'svyaz-dark-theme',
      Once(root) {
        root.walkRules((rule) => {
          if (rule.selector.includes('[data-theme') || rule.parent?.name?.includes('keyframes'))
            return;
          const dark = rule.clone({
            selector: rule.selectors
              .map((selector) => `html[data-theme='dark'] ${selector.trim()}`)
              .join(', '),
            nodes: [],
          });
          rule.walkDecls((declaration) => {
            if (!COLOR_PROPERTY.test(declaration.prop)) return;
            const value = declaration.value.replace(COLOR_TOKEN, (token) =>
              recolor(token, declaration.prop),
            );
            if (value !== declaration.value || value.includes('var(--control-hover-')) {
              dark.append(declaration.clone({ value }));
            }
          });
          if (dark.nodes.length) rule.after(dark);
        });
      },
    },
  ],
};
