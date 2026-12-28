// Native services and renderer responses may stall during launch or quit.
export async function withDeadline<T>(job: Promise<T>, ms = 1500) {
  let timer: NodeJS.Timeout | undefined
  try {
    return await Promise.race([
      job,
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), ms)
        timer.unref()
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}
