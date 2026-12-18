export interface AppConfiguration {
    app: {
       name:string,
       port:number,
       environment: string
    },
    database:{
        url:string
    }
}