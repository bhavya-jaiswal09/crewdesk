import api from './api'

export async function fetchTeams(signal) {
  const { data: response } = await api.get('/admin/teams', { signal })
  const teams = response?.data
  if (!Array.isArray(teams)) throw new Error('Invalid teams response')

  return teams
}

export async function fetchAdminTeamPage(params, signal) {
  const { data: response } = await api.get('/admin/teams', { params, signal })
  const pagination = response?.pagination
  if (
    !Array.isArray(response?.data) ||
    !['page', 'limit', 'totalItems', 'totalPages'].every(
      (key) => Number.isSafeInteger(pagination?.[key]),
    ) ||
    typeof pagination?.hasNextPage !== 'boolean' ||
    typeof pagination?.hasPreviousPage !== 'boolean'
  ) {
    throw new Error('Invalid team page response')
  }
  return response
}

export async function fetchTeamStatistics(signal) {
  const teams = await fetchTeams(signal)
  return {
    total: teams.length,
    active: teams.filter((team) => team.isActive === true).length,
  }
}

export async function fetchTaskStatistics(signal) {
  const tasks = await fetchTasks(signal)

  const counts = { todo: 0, 'in-progress': 0, completed: 0 }
  for (const { status } of tasks) {
    if (!Object.hasOwn(counts, status)) throw new Error('Invalid task status')
    counts[status] += 1
  }

  return { total: tasks.length, counts }
}

export async function createTeam(name) {
  await api.post('/admin/teams', { name })
}

export async function updateTeam(id, name) {
  await api.patch(`/admin/teams/${encodeURIComponent(id)}`, { name })
}

export async function deactivateTeam(id) {
  await api.delete(`/admin/teams/${encodeURIComponent(id)}`)
}

export async function fetchEmployees(teamId, signal) {
  const { data: response } = await api.get(
    `/admin/teams/${encodeURIComponent(teamId)}/employees`,
    { signal },
  )
  if (!Array.isArray(response?.data))
    throw new Error('Invalid employees response')

  return response.data.map(({ _id, name, email, isActive, createdAt }) => ({
    _id,
    name,
    email,
    isActive,
    createdAt,
  }))
}

async function fetchOrganizationEmployeeList(params, signal) {
  const { data: response } = await api.get('/admin/employees', { params, signal })
  return response
}

export async function fetchOrganizationEmployees(signal) {
  const response = await fetchOrganizationEmployeeList(undefined, signal)
  if (!Array.isArray(response?.data)) throw new Error('Invalid employees response')
  return response.data
}

export async function fetchEmployeePage(params, signal) {
  const response = await fetchOrganizationEmployeeList(params, signal)
  const pagination = response?.pagination
  if (
    !Array.isArray(response?.data) ||
    !['page', 'limit', 'totalItems', 'totalPages'].every(
      (key) => Number.isSafeInteger(pagination?.[key]),
    ) ||
    typeof pagination?.hasNextPage !== 'boolean' ||
    typeof pagination?.hasPreviousPage !== 'boolean'
  ) {
    throw new Error('Invalid employee page response')
  }
  return response
}

export async function createEmployee(teamId, fields) {
  await api.post(`/admin/teams/${encodeURIComponent(teamId)}/employees`, fields)
}

export async function transferEmployee(id, teamId) {
  await api.patch(`/admin/employees/${encodeURIComponent(id)}`, { teamId })
}

export async function reactivateEmployee(id) {
  await api.patch(`/admin/employees/${encodeURIComponent(id)}`, {
    isActive: true,
  })
}

export async function deactivateEmployee(id) {
  await api.delete(`/admin/employees/${encodeURIComponent(id)}`)
}

export const TASK_STATUS_LABELS = {
  todo: 'Pending',
  'in-progress': 'In progress',
  completed: 'Completed',
}

export const TASK_PRIORITY_LABELS = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
}

export async function fetchTasks(signal) {
  const { data: response } = await api.get('/admin/tasks', { signal })
  if (!Array.isArray(response?.data)) throw new Error('Invalid tasks response')
  return response.data
}

export async function fetchTaskPage(params, signal) {
  const { data: response } = await api.get('/admin/tasks', { params, signal })
  const pagination = response?.pagination
  if (
    !Array.isArray(response?.data) ||
    !['page', 'limit', 'totalItems', 'totalPages'].every(
      (key) => Number.isSafeInteger(pagination?.[key]),
    ) ||
    typeof pagination?.hasNextPage !== 'boolean' ||
    typeof pagination?.hasPreviousPage !== 'boolean'
  ) {
    throw new Error('Invalid task page response')
  }
  return response
}

export async function createTask(employeeId, fields) {
  await api.post(
    `/admin/task/employee/${encodeURIComponent(employeeId)}`,
    fields,
  )
}

export async function updateTask(id, fields) {
  await api.patch(`/admin/tasks/${encodeURIComponent(id)}`, fields)
}

export async function deleteTask(id) {
  await api.delete(`/admin/tasks/${encodeURIComponent(id)}`)
}
