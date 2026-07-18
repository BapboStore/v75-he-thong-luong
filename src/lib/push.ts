/**
 * Web Push client-side (v0.27).
 * Đăng ký/huỷ thông báo đẩy cho THIẾT BỊ hiện tại; subscription lưu vào
 * bảng push_subscriptions (RLS: mỗi user quản dòng của mình).
 * Lưu ý iOS: chỉ hoạt động từ iOS 16.4+ và khi đã "Thêm vào MH chính".
 */
import { savePushSubscription, deletePushSubscription } from '@/lib/api'

const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined

export function isPushSupported(): boolean {
  return typeof window !== 'undefined'
    && 'serviceWorker' in navigator
    && 'PushManager' in window
    && 'Notification' in window
    && !!VAPID_PUBLIC_KEY
}

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4)
  const b64 = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = window.atob(b64)
  const arr = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i)
  return arr
}

/** Thiết bị này đã đăng ký push chưa (theo trình duyệt, không hỏi server). */
export async function getPushStatus(): Promise<'unsupported' | 'denied' | 'subscribed' | 'off'> {
  if (!isPushSupported()) return 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  return sub ? 'subscribed' : 'off'
}

/** Bật thông báo trên thiết bị này (xin quyền → subscribe → lưu DB). */
export async function subscribePush(userId: string): Promise<void> {
  if (!isPushSupported()) throw new Error('Trình duyệt này không hỗ trợ thông báo đẩy.')
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') throw new Error('Bạn chưa cấp quyền thông báo cho trang web.')

  const reg = await navigator.serviceWorker.ready
  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    // cast: TS mới phân biệt ArrayBuffer/SharedArrayBuffer trong TypedArray generic
    applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY!) as BufferSource,
  })
  const raw = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } }
  if (!raw.endpoint || !raw.keys?.p256dh || !raw.keys?.auth) {
    throw new Error('Không đọc được thông tin đăng ký push.')
  }
  await savePushSubscription({
    user_id: userId,
    endpoint: raw.endpoint,
    p256dh: raw.keys.p256dh,
    auth: raw.keys.auth,
    user_agent: navigator.userAgent.slice(0, 250),
  })
}

/** Tắt thông báo trên thiết bị này (huỷ subscribe + xoá DB). */
export async function unsubscribePush(): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  if (sub) {
    await deletePushSubscription(sub.endpoint).catch(() => { /* dòng DB có thể đã bị dọn */ })
    await sub.unsubscribe()
  }
}
