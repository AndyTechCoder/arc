declare module '*.css'
declare module '*.jpg' {
  const filename: string
  export default filename
}
