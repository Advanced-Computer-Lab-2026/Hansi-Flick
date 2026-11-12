// Helper to fetch and download the official payment receipt or deferred confirmation PDF.
export async function downloadReceiptPdf(api, paymentId, filename = 'receipt.pdf') {
  let blob
  try {
    blob = await api.get(`/extra-hours-payments/payments/${paymentId}/receipt/pdf`, {
      responseType: 'blob',
    })
  } catch (error) {
    const body = error?.response?.data
    let message = 'Could not download the document. Please try again'
    if (body instanceof Blob) {
      try {
        const text = await body.text()
        message = JSON.parse(text).message || message
      } catch {
        /* Ignore parse error and keep default */
      }
    } else if (body?.message) {
      message = body.message
    }
    const err = new Error(message)
    err.status = error?.response?.status
    throw err
  }

  if (!(blob instanceof Blob) || (await blob.slice(0, 5).text()) !== '%PDF-') {
    throw new Error('The server did not return a valid PDF document. Please try again')
  }

  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  try {
    anchor.href = url
    anchor.download = filename
    document.body.appendChild(anchor)
    anchor.click()
  } finally {
    anchor.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}
