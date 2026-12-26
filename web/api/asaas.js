// Vercel Serverless Function: Integração Completa com a API do Asaas (Sandbox & Produção)
// Resolve problemas de CORS do navegador e garante que cobranças e simulações reflitam no dashboard do Asaas

export default async function handler(req, res) {
  // CORS Headers
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', 'https://drivehora.agenc-ia.net');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido. Use POST.' });
  }

  // 1. Só usuário logado no Appwrite pode chamar (JWT enviado pelo app)
  const authHeader = String(req.headers['authorization'] || '');
  const jwt = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!jwt) {
    return res.status(401).json({ error: 'Faça login para usar o pagamento.' });
  }
  try {
    const endpoint = (process.env.APPWRITE_ENDPOINT || 'https://appwrite.agenc-ia.net/v1').replace(/\/$/, '');
    const project = process.env.APPWRITE_PROJECT_ID || '6afc487f000271f31bd1';
    const who = await fetch(`${endpoint}/account`, { headers: { 'X-Appwrite-Project': project, 'X-Appwrite-JWT': jwt } });
    if (!who.ok) return res.status(401).json({ error: 'Sessão inválida. Entre novamente.' });
  } catch {
    return res.status(502).json({ error: 'Não foi possível validar o login agora.' });
  }

  // 2. A chave do Asaas fica só no servidor (variável de ambiente), nunca no navegador nem no banco
  const {
    action,
    paymentId,
    rideId,
    amount,
    description = 'DriveHora - Corrida',
    clientName = 'Passageiro DriveHora',
    clientEmail = 'passageiro@drivehora.app',
    clientCpf = '01234567890'
  } = req.body || {};

  const cleanKey = String(process.env.ASAAS_API_KEY || '').trim();
  if (!cleanKey) {
    return res.status(503).json({ error: 'Chave do Asaas não configurada no servidor.' });
  }
  const environment = process.env.ASAAS_ENV === 'production' ? 'production' : 'sandbox';
  const baseUrl = environment === 'production'
    ? 'https://api.asaas.com/v3'
    : 'https://api-sandbox.asaas.com/v3';

  try {
    // -------------------------------------------------------------------------
    // 1. Criar Cobrança Pix no Asaas
    // -------------------------------------------------------------------------
    if (action === 'health') {
      const h = await fetch(`${baseUrl}/payments?limit=1`, { headers: { 'access_token': cleanKey, 'User-Agent': 'DriveHora/1.0' } });
      return res.status(200).json({ operational: h.ok, environment, status: h.status });
    }

    if (action === 'create_pix') {
      // 1.1 Localizar ou Criar Cliente no Asaas
      let customerId = null;

      try {
        const listCustRes = await fetch(`${baseUrl}/customers?limit=1`, {
          headers: { 'access_token': cleanKey, 'User-Agent': 'DriveHora/1.0' }
        });
        if (listCustRes.ok) {
          const listData = await listCustRes.json();
          if (listData?.data && listData.data.length > 0) {
            customerId = listData.data[0].id;
          }
        }
      } catch (err) {
        console.warn('Erro ao listar clientes no Asaas:', err);
      }

      // Se ainda não existir cliente, cria um novo
      if (!customerId) {
        const createCustRes = await fetch(`${baseUrl}/customers`, {
          method: 'POST',
          headers: {
            'access_token': cleanKey,
            'Content-Type': 'application/json',
            'User-Agent': 'DriveHora/1.0'
          },
          body: JSON.stringify({
            name: clientName,
            email: clientEmail,
            cpfCnpj: clientCpf
          })
        });

        if (createCustRes.ok) {
          const newCust = await createCustRes.json();
          customerId = newCust.id;
        } else {
          const errData = await createCustRes.json().catch(() => ({}));
          console.warn('Falha ao criar cliente no Asaas:', errData);
        }
      }

      if (!customerId) {
        return res.status(400).json({ error: 'Não foi possível registrar o cliente no Asaas.' });
      }

      // 1.2 Criar a cobrança Pix
      const dueDate = new Date();
      dueDate.setDate(dueDate.getDate() + 1);
      const dueDateStr = dueDate.toISOString().split('T')[0];

      const payRes = await fetch(`${baseUrl}/payments`, {
        method: 'POST',
        headers: {
          'access_token': cleanKey,
          'Content-Type': 'application/json',
          'User-Agent': 'DriveHora/1.0'
        },
        body: JSON.stringify({
          customer: customerId,
          billingType: 'PIX',
          value: Number(amount) || 50,
          dueDate: dueDateStr,
          description: description,
          externalReference: rideId
        })
      });

      if (!payRes.ok) {
        const errPay = await payRes.json().catch(() => ({}));
        return res.status(payRes.status).json({
          error: errPay?.errors?.[0]?.description || 'Erro ao criar cobrança no Asaas.'
        });
      }

      const payData = await payRes.json();
      const realPaymentId = payData.id;

      // 1.3 Obter QR Code e Copia e Cola do Asaas
      const qrRes = await fetch(`${baseUrl}/payments/${realPaymentId}/pixQrCode`, {
        headers: {
          'access_token': cleanKey,
          'User-Agent': 'DriveHora/1.0'
        }
      });

      let pixQrCodeUrl = undefined;
      let pixCopiaECola = undefined;
      let expiresAt = undefined;

      if (qrRes.ok) {
        const qrData = await qrRes.json();
        pixQrCodeUrl = qrData.encodedImage ? `data:image/png;base64,${qrData.encodedImage}` : undefined;
        pixCopiaECola = qrData.payload;
        expiresAt = qrData.expirationDate;
      }

      return res.status(200).json({
        success: true,
        externalId: realPaymentId,
        pixQrCodeUrl,
        pixCopiaECola,
        expiresAt
      });
    }

    // -------------------------------------------------------------------------
    // 2. Simular Pagamento no Asaas (Ambiente de Testes / Sandbox)
    // -------------------------------------------------------------------------
    if (action === 'simulate_payment') {
      if (environment !== 'sandbox') {
        return res.status(403).json({ error: 'Simulação de pagamento só existe no ambiente de testes.' });
      }
      if (!paymentId) {
        return res.status(400).json({ error: 'ID da cobrança do Asaas não informado.' });
      }

      const today = new Date().toISOString().split('T')[0];
      const simRes = await fetch(`${baseUrl}/payments/${paymentId}/receiveInCash`, {
        method: 'POST',
        headers: {
          'access_token': cleanKey,
          'Content-Type': 'application/json',
          'User-Agent': 'DriveHora/1.0'
        },
        body: JSON.stringify({
          paymentDate: today,
          value: Number(amount) || undefined
        })
      });

      if (!simRes.ok) {
        const errSim = await simRes.json().catch(() => ({}));
        return res.status(simRes.status).json({
          error: errSim?.errors?.[0]?.description || 'Erro ao simular recebimento no Asaas.'
        });
      }

      const simData = await simRes.json();
      return res.status(200).json({
        success: true,
        message: 'Pagamento confirmado e registrado como RECEBIDO no Asaas!',
        status: simData.status,
        paymentId: simData.id
      });
    }

    return res.status(400).json({ error: 'Ação não reconhecida.' });
  } catch (e) {
    console.error('Erro na API Serverless Asaas:', e);
    return res.status(500).json({ error: e.message || 'Erro interno no servidor.' });
  }
}
