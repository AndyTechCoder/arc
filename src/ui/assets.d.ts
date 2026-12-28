declare module '*.css'
declare module '*.png' {
  const filename: string
  export default filename
}
declare module '*.jpg' {
  const filename: string
  export default filename
}
declare module '*.woff2' {
  const filename: string
  export default filename
}

declare module 'arc:easel-export' {
  interface Asset {
    script: string
    style: string
    hash: string
  }
  const viewer: {
    fonts: { family: string; weight: string; file: string; data: string }[]
    licenses: string
    board: Asset
    gallery: Asset
  }
  export default viewer
}
declare module 'monaco-editor/editor/contrib/suggest/browser/suggestController'
