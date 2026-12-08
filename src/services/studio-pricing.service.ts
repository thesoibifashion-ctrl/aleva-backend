import * as repo from '../repositories/studio-pricing.repository.js';
import { findServiceBySlug } from '../repositories/studio.repository.js';
import { AppError } from '../utils/AppError.js';
import type { CreateStudioPricingAddonInput, CreateStudioPricingOptionInput, CreateStudioPricingPackageInput, UpdateStudioPricingAddonInput, UpdateStudioPricingOptionInput, UpdateStudioPricingPackageInput } from '../types/studio-pricing.types.js';
function dbError(error:unknown):never{const code=(error as {code?:string}|null)?.code;if(code==='23505')throw AppError.conflict('A pricing record with this slug already exists');if(code==='23503')throw AppError.badRequest('The selected service, pricing option or package is invalid');if(code==='23514')throw AppError.badRequest('Pricing values are invalid');throw error;}
export const listPublicServicePricing=(serviceId:string)=>repo.listStudioPricingOptions(serviceId,true);
export async function getPublicPricingOption(serviceSlug:string,identifier:string){
  const service = await findServiceBySlug(serviceSlug,true); if(!service)throw AppError.notFound('Studio service not found');
  const v=await repo.findStudioPricingOption(identifier,service.id,true);if(!v)throw AppError.notFound('Photography pricing option not found');return v;
}
export async function getPublicPricingPackage(serviceSlug:string,optionIdentifier:string,identifier:string){
  const option=await getPublicPricingOption(serviceSlug,optionIdentifier);
  const v=option.packages.find((item)=>item.id===identifier||item.slug===identifier);
  if(!v)throw AppError.notFound('Photography package not found');
  return {...v,serviceId:option.serviceId,option:{id:option.id,name:option.name,slug:option.slug}};
}
export const listAdminPricingOptions=(serviceId:string)=>repo.listStudioPricingOptions(serviceId,false);
export async function getAdminPricingOption(id:string){const v=await repo.findStudioPricingOption(id);if(!v)throw AppError.notFound('Photography pricing option not found');return v;}
export async function getAdminPricingPackage(id:string){const v=await repo.findAdminPricingPackage(id);if(!v)throw AppError.notFound('Photography package not found');return v;}
export async function createAdminPricingOption(serviceId:string,input:CreateStudioPricingOptionInput){try{return await repo.createPricingOption(serviceId,input);}catch(e){return dbError(e);}}
export async function updateAdminPricingOption(id:string,input:UpdateStudioPricingOptionInput){try{const v=await repo.updatePricingOption(id,input);if(!v)throw AppError.notFound('Photography pricing option not found');return v;}catch(e){return dbError(e);}}
export async function deleteAdminPricingOption(id:string){const result=await repo.deletePricingOption(id);if(result==='missing')throw AppError.notFound('Photography pricing option not found');if(result==='history')throw AppError.conflict('This pricing option has booking history; deactivate it instead of deleting it');}
export async function createAdminPricingPackage(optionId:string,input:CreateStudioPricingPackageInput){try{return await repo.createPricingPackage(optionId,input);}catch(e){return dbError(e);}}
export async function updateAdminPricingPackage(id:string,input:UpdateStudioPricingPackageInput){try{const v=await repo.updatePricingPackage(id,input);if(!v)throw AppError.notFound('Photography package not found');return v;}catch(e){return dbError(e);}}
export async function deleteAdminPricingPackage(id:string){const result=await repo.deletePricingPackage(id);if(result==='missing')throw AppError.notFound('Photography package not found');if(result==='history')throw AppError.conflict('This package has booking history; deactivate it instead of deleting it');}
export const listAdminPricingAddons=repo.listPricingAddons;
export async function createAdminPricingAddon(serviceId:string,input:CreateStudioPricingAddonInput){try{return await repo.createPricingAddon(serviceId,input);}catch(e){return dbError(e);}}
export async function updateAdminPricingAddon(id:string,input:UpdateStudioPricingAddonInput){try{const v=await repo.updatePricingAddon(id,input);if(!v)throw AppError.notFound('Photography add-on not found');return v;}catch(e){return dbError(e);}}
export async function deleteAdminPricingAddon(id:string){const result=await repo.deletePricingAddon(id);if(result==='missing')throw AppError.notFound('Photography add-on not found');if(result==='history')throw AppError.conflict('This add-on has booking history; deactivate it instead of deleting it');}
