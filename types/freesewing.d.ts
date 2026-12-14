declare module '@freesewing/hugo' {
  export class Hugo {
    constructor(settings?: Record<string, unknown>)
    draft(): this
    render(): string
  }
}
declare module '@freesewing/models'
