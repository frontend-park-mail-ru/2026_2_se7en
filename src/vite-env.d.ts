/// <reference types="vite/client" />

declare module '*.scss';

declare module 'virtual:public-art' {
  const urls: Readonly<Record<string, string>>;
  export default urls;
}
