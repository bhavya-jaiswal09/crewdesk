import axios from 'axios'

const api = axios.create({
  baseURL: '/api/auth',
  withCredentials: true,
  timeout: 10000,
})

export async function fetchProfile() {
  const { data } = await api.get('/me')
  return data?.data
}

export async function logIn(credentials) {
  await api.post('/login', credentials)
}

export async function logOut() {
  await api.post('/logout')
}
