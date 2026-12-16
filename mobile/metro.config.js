// Metro: приложение берёт логику из общего кода веб-версии (../src), а библиотеки — только из mobile/node_modules,
// чтобы React и zustand были в одном экземпляре.
const path = require('path')
const { getDefaultConfig } = require('expo/metro-config')

const root = path.resolve(__dirname, '..')
const config = getDefaultConfig(__dirname)

config.watchFolders = [path.join(root, 'src')]
const shared = path.join(root, 'src') + path.sep
const entry = path.join(__dirname, 'index.ts')

// Модель в браузере (WebLLM) в телефоне не нужна: на iPhone ассистент работает через облачный ключ.
const shims = {
  '@mlc-ai/web-llm': path.join(__dirname, 'src/shims/web-llm.ts'),
}
const upstream = config.resolver.resolveRequest
config.resolver.resolveRequest = (ctx, name, platform) => {
  if (shims[name]) return { type: 'sourceFile', filePath: shims[name] }
  // Библиотеки из общего кода ищем так, будто их импортирует само приложение
  const bare = !name.startsWith('.') && !path.isAbsolute(name)
  const c = bare && ctx.originModulePath.startsWith(shared) ? { ...ctx, originModulePath: entry } : ctx
  return upstream ? upstream(c, name, platform) : c.resolveRequest(c, name, platform)
}

module.exports = config
