// Autenticação real (Appwrite Auth): login por e-mail e senha; primeiro acesso,
// cadastro e "esqueci a senha" confirmam o e-mail por um código e definem a senha.
import { ID } from 'appwrite';
import { appwriteAccount } from '../appwrite';

const mensagem = (e: any): string => String(e?.message || e || '');

export const authTraduzErro = (e: any): string => {
  const code = e?.code;
  const msg = mensagem(e).toLowerCase();
  if (code === 401 || msg.includes('invalid credentials')) return 'E-mail ou senha incorretos.';
  if (code === 429) return 'Muitas tentativas. Aguarde alguns minutos e tente de novo.';
  if (msg.includes('invalid token') || msg.includes('secret') || msg.includes('expired')) return 'Código inválido ou expirado. Peça um novo código.';
  if (msg.includes('password')) return 'A senha precisa ter no mínimo 8 caracteres.';
  if (msg.includes('network') || msg.includes('failed to fetch')) return 'Sem conexão com o servidor. Verifique a internet e tente de novo.';
  return 'Não foi possível concluir agora. Tente novamente em instantes.';
};

export const authTemSessao = async (): Promise<boolean> => {
  try { await appwriteAccount.get(); return true; } catch { return false; }
};

export const authLogin = async (email: string, senha: string): Promise<void> => {
  try { await appwriteAccount.deleteSession('current'); } catch { /* sem sessão anterior */ }
  await appwriteAccount.createEmailPasswordSession(email, senha);
};

// Envia o código de 6 dígitos ao e-mail. O userId é o mesmo ID do perfil (permite permissões por usuário).
export const authEnviarCodigo = async (userId: string, email: string): Promise<void> => {
  try { await appwriteAccount.deleteSession('current'); } catch { /* sem sessão anterior */ }
  await appwriteAccount.createEmailToken(userId, email);
};

export const authConfirmarCodigoDefinirSenha = async (userId: string, codigo: string, novaSenha: string, nome?: string): Promise<void> => {
  await appwriteAccount.createSession(userId, codigo.trim());
  await appwriteAccount.updatePassword(novaSenha);
  if (nome) { try { await appwriteAccount.updateName(nome); } catch { /* nome é opcional */ } }
};

export const authSair = async (): Promise<void> => {
  try { await appwriteAccount.deleteSession('current'); } catch { /* já sem sessão */ }
};

export const authNovoId = () => ID.unique();
