// Link do cliente (MKT51): gera o link de conexao de 24 h da instancia.
// Usa a chave global (apiGlobal), a mesma que o servidor exige em POST /connect/api/link.
import { apiGlobal } from "../api";

export type ClientLink = { url: string; expiresAt: number };

export const createClientLink = async (instanceName: string): Promise<ClientLink> => {
  const response = await apiGlobal.post<ClientLink>("/connect/api/link", { instance: instanceName });
  return response.data;
};
