import api from './api'

export async function fetchProfile() {
  const { data } = await api.get('/auth/me')
  return data?.data
}

export async function logIn(credentials) {
  await api.post('/auth/login', credentials)
}

export async function logOut() {
  await api.post('/auth/logout')
}
