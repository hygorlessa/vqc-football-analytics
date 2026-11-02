import type { Response } from 'express';

/**
 * Team/playbook services throw errors with an explicit 4xx httpStatus when the
 * caller did something wrong (forbidden, not found, conflict, invalid input).
 * Only those may expose their message; everything else is an internal 500 that
 * returns the stable fallback text (P0.2: no raw exception text in HTTP 500).
 */
export function sendRouteError(res:Response,err:unknown,fallbackMessage:string):Response {
 const record=(err&&typeof err==='object')?err as {httpStatus?:unknown;message?:unknown}:{};
 const status=typeof record.httpStatus==='number'&&record.httpStatus>=400&&record.httpStatus<500?record.httpStatus:500;
 if(status===500)return res.status(500).json({error:fallbackMessage});
 const message=typeof record.message==='string'&&record.message?record.message:fallbackMessage;
 return res.status(status).json({error:message});
}
