import type { MessageElement } from '../types/webqq'

export const hasValidContent = (element: MessageElement): boolean => !!(
  element.textElement || element.picElement || element.fileElement || element.pttElement ||
  element.videoElement || element.faceElement || element.grayTipElement || element.arkElement ||
  element.marketFaceElement || element.multiForwardMsgElement || element.markdownElement?.content?.trim()
)
