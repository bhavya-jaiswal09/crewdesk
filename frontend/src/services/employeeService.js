import api from './api'

export async function fetchEmployeeTasks(signal) {
  const { data: response } = await api.get('/employee/tasks', { signal })
  if (!Array.isArray(response?.data)) {
    throw new Error('Invalid employee tasks response')
  }
  return response.data
}

export async function fetchEmployeeTask(taskId, signal) {
  const { data: response } = await api.get(
    `/employee/tasks/${encodeURIComponent(taskId)}`,
    { signal },
  )
  if (!response?.data?._id) throw new Error('Invalid employee task response')
  return response.data
}

export async function updateEmployeeTaskStatus(taskId, status) {
  const { data: response } = await api.patch(
    `/employee/tasks/${encodeURIComponent(taskId)}`,
    { status },
  )
  if (response?.data?._id !== taskId || response.data.status !== status) {
    throw new Error('Invalid employee task update response')
  }
  return response.data
}
