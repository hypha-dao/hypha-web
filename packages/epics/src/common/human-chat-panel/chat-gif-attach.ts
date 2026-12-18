/** Composer listens and pushes the file as an image draft. */
export const HYPHA_CHAT_ATTACH_GIF_EVENT = 'hypha-chat-attach-gif';

export type HyphaChatAttachGifDetail = { file: File };

export function requestAttachChatGif(file: File) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<HyphaChatAttachGifDetail>(HYPHA_CHAT_ATTACH_GIF_EVENT, {
      detail: { file },
    }),
  );
}
