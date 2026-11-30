import { parsePaymentText } from './paymentText';

export async function recognizePaymentImage(file: File, onProgress: (message: string) => void) {
  if (file.size > 20 * 1024 * 1024) throw new Error('请选择小于 20 MB 的账单截图。');

  onProgress('正在准备文字识别…');
  const { createWorker, PSM } = await import('tesseract.js');
  const worker = await createWorker(['chi_sim', 'eng'], 1, {
    logger: ({ status, progress }) => {
      if (status === 'recognizing text') onProgress(`正在识别文字 ${Math.round(progress * 100)}%`);
    },
  });

  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
    const { data } = await worker.recognize(file);
    if (!data.text.trim()) throw new Error('没有识别到文字，请换一张清晰的截图。');
    return parsePaymentText(data.text);
  } finally {
    await worker.terminate();
  }
}
