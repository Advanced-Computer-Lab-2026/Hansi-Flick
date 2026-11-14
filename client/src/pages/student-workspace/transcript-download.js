// The shared Axios interceptor returns the response body, including Blob bodies.
// Inspect the MIME type AND PDF signature before creating any download URL.
export async function fetchTranscriptPdf(api, studentId, transcript, signal) {
  let blob
  try {
    blob = await api.get(`/students/${studentId}/transcripts/pdf`, {
      params: { academicYear: transcript.academicYear, revision: transcript.revision },
      responseType: 'blob',
      signal,
    })
  } catch (error) {
    const body = error?.response?.data
    let message = 'Could not download the PDF. Please try again'
    if (body instanceof Blob) {
      try {
        message = JSON.parse(await body.text()).message || message
      } catch {
        /* HTML/proxy errors use the fallback. */
      }
    } else if (body?.message) message = body.message
    const failure = new Error(message)
    failure.status = error?.response?.status
    throw failure
  }
  if (
    !(blob instanceof Blob) ||
    blob.type.split(';')[0] !== 'application/pdf' ||
    (await blob.slice(0, 5).text()) !== '%PDF-'
  ) {
    throw new Error('The server did not return a PDF. Please try again')
  }
  return blob
}

export function saveTranscriptPdf(blob, filename) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  try {
    anchor.href = url
    anchor.download = filename
    document.body.appendChild(anchor)
    anchor.click()
  } finally {
    anchor.remove()
    // Give the browser time to start consuming the Blob before releasing it.
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}
