import { BASE, client } from './client.js'

const withPagination = (path, page = 1, limit = 20) =>
  `${path}?page=${page}&limit=${limit}`

// Dashboard
export const getDashboardApi = () =>
  client.get('/api/admin/dashboard')

// Classes
export const getClassesApi = (page, limit) =>
  client.get(withPagination('/api/admin/classes', page, limit))

export const getClassStudentsApi = (id) =>
  client.get(`/api/admin/classes/${id}/students`)

export const createClassApi = (data) =>
  client.post('/api/admin/classes', data)

export const updateClassApi = (id, data) =>
  client.patch(`/api/admin/classes/${id}`, data)

export const deleteClassApi = (id) =>
  client.delete(`/api/admin/classes/${id}`)

// Teachers from the directory, for the class form
export const getTeachersApi = () =>
  client.get('/api/admin/teachers')

// Items (types)
export const getItemsApi = () =>
  client.get('/api/admin/items')

export const addItemApi = (data) =>
  client.post('/api/admin/items', data)

export const updateItemApi = (id, data) =>
  client.patch(`/api/admin/items/${id}`, data)

export const deleteItemApi = (id) =>
  client.delete(`/api/admin/items/${id}`)

// Item Units
export const getItemUnitsApi = (page, limit, status, { missingQr = false } = {}) => {
  let url = withPagination('/api/admin/item-units', page, limit)
  if (status) url += `&status=${status}`
  if (missingQr) url += '&missing_qr=true'
  return client.get(url)
}

// QR sticker: a q.me-qr.com link or the 8 characters (parsed on the server)
export const setUnitQrTokenApi = (id, qr) =>
  client.put(`/api/admin/item-units/${id}/qr-token`, { qr })

export const addItemUnitApi = (data) =>
  client.post('/api/admin/item-units', data)

export const updateItemUnitApi = (id, data) =>
  client.patch(`/api/admin/item-units/${id}`, data)

export const deleteItemUnitApi = (id) =>
  client.delete(`/api/admin/item-units/${id}`)

// Reservations (admin view with filters — merged page)
export const getAdminReservationsApi = (page, limit, filters = {}) => {
  let url = withPagination('/api/admin/reservations', page, limit)
  if (filters.status)    url += `&status=${filters.status}`
  if (filters.user_id)   url += `&user_id=${filters.user_id}`
  if (filters.class_id)  url += `&class_id=${filters.class_id}`
  if (filters.date_from) url += `&date_from=${filters.date_from}`
  if (filters.date_to)   url += `&date_to=${filters.date_to}`
  return client.get(url)
}

export const getReservationDetailApi = (id) =>
  client.get(`/api/admin/reservations/${id}`)

// Verification
export const getPendingReturnsApi = (page, limit) =>
  client.get(withPagination('/api/admin/pending-returns', page, limit))

export const verifyReturnApi = (id) =>
  client.patch(`/api/admin/reservations/${id}/verify`)

export const reportIssueApi = (id) =>
  client.patch(`/api/admin/reservations/${id}/report`)

// Logs
export const getLogsApi = (page, limit, filters = {}) => {
  let url = withPagination('/api/admin/logs', page, limit)
  if (filters.user_id) url += `&user_id=${filters.user_id}`
  if (filters.class_id) url += `&class_id=${filters.class_id}`
  if (filters.date_from) url += `&date_from=${filters.date_from}`
  if (filters.date_to) url += `&date_to=${filters.date_to}`
  return client.get(url)
}

// Lookups
export const getLabsApi = () =>
  client.get('/api/admin/labs')

export const getCoursesApi = () =>
  client.get('/api/admin/courses')

export const getLabChecklistApi = (labId) =>
  client.get(`/api/admin/labs/${labId}/checklist`)

// Feedback
export const getFeedbackApi = (page, limit) =>
  client.get(withPagination('/api/admin/feedback', page, limit))

// Requests waiting for the admin's decision
export const getRequestsToApproveApi = () =>
  client.get('/api/requests/to-approve?limit=100')

export const decideRequestApi = (id, decision, reason) =>
  client.patch(`/api/requests/${id}/decision`, { decision, reason })

// Downloads with the admin's session cookie (same origin through the dev proxy)
export const requestAttachmentUrl = (id) => `${BASE}/api/requests/${id}/attachment`

// Registered faces
export const getFacesApi = () => client.get('/api/admin/faces')
// Accounts: directory people plus admin-made students and teachers
export const getAccountsApi = () => client.get('/api/admin/accounts')
export const createAccountApi = (data) => client.post('/api/admin/accounts', data)
export const resetAccountPasswordApi = (id, password) =>
  client.patch(`/api/admin/accounts/${encodeURIComponent(id)}/password`, { password })
// Refused (409) while they still have an item out.
export const deleteAccountApi = (id) => client.delete(`/api/admin/accounts/${encodeURIComponent(id)}`)

// Enrolment: the admin puts a student in one class session (or takes them out).
export const getStudentClassesApi = (studentId) =>
  client.get(`/api/admin/accounts/${encodeURIComponent(studentId)}/classes`)
export const enrolStudentApi = (classId, userId) =>
  client.post(`/api/admin/classes/${classId}/students`, { user_id: userId })
export const unenrolStudentApi = (classId, userId) =>
  client.delete(`/api/admin/classes/${classId}/students/${encodeURIComponent(userId)}`)
export const clearFaceApi = (userId) => client.delete(`/api/admin/users/${encodeURIComponent(userId)}/face`)
export const returnPhotoUrl = (id) => `${BASE}/api/admin/return-photos/${id}`
export const checkoutPhotoUrl = (kind, scanId) => `${BASE}/api/admin/checkout-photos/${kind}/${scanId}`
export const faceImageUrl = (userId) => `${BASE}/api/admin/users/${encodeURIComponent(userId)}/face`

// Notifications (the admin's own)
export const getNotificationsApi = () => client.get('/api/notifications?limit=100')
export const getUnreadCountApi = () => client.get('/api/notifications/unread-count')
export const markNotificationReadApi = (id) => client.patch(`/api/notifications/${id}/read`, {})
export const markAllNotificationsReadApi = () => client.patch('/api/notifications/read-all', {})
