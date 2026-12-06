const API_BASE_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export async function apiRequest(endpoint, { method = 'GET', body = null, token = null, isFormData = false, responseType = 'json' } = {}) {
  const currentToken = token || localStorage.getItem('voter_portal_token');

  const headers = {};
  if (currentToken) {
    headers['Authorization'] = `Bearer ${currentToken}`;
  }

  if (!isFormData && body) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    method,
    headers,
    body: isFormData ? body : (body ? JSON.stringify(body) : undefined),
  });

  const contentType = response.headers.get('content-type') || '';
  const isBinaryDownload =
    responseType === 'blob' ||
    contentType.includes('text/csv') ||
    contentType.includes('application/pdf') ||
    contentType.includes('spreadsheetml') ||
    contentType.includes('octet-stream');

  if (isBinaryDownload) {
    if (!response.ok) {
      let errMsg = `Download failed with status ${response.status}`;
      try {
        const j = await response.json();
        if (j?.message) errMsg = j.message;
      } catch {}
      throw new Error(errMsg);
    }
    return await response.blob();
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const errorMsg = (data && data.message) || `Request failed with status ${response.status}`;
    const err = new Error(errorMsg);
    err.status = response.status;
    err.data = data;
    throw err;
  }

  return data;
}

export function triggerBlobDownload(blob, filename) {
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}
