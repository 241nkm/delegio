// Заглушка WebLLM: в нативном приложении модель в браузере не используется (на iPhone — облачный ключ).
/* eslint-disable @typescript-eslint/no-explicit-any */
const off = (): never => { throw new Error('WebLLM недоступен в приложении') }
export const WebWorkerMLCEngineHandler: any = class { onmessage(): void {} }
export async function CreateWebWorkerMLCEngine(_w: unknown, _id: string, _o: { initProgressCallback?: (r: { progress: number; text: string }) => void }): Promise<any> { return off() }
export const deleteModelAllInfoInCache: any = async () => {}
export const prebuiltAppConfig: any = { model_list: [] }
