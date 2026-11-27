require('dotenv').config();
const express = require('express');
const cors = require('cors');
const axios = require('axios');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');

const app = express();
app.use(cors());
app.use(express.json({ limit: '50mb' }));

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

const evolutionBaseUrl = String(process.env.EVOLUTION_URL || 'http://127.0.0.1:8080')
  .replace('://localhost', '://127.0.0.1')
  .replace(/\/$/, '');

const evoApi = axios.create({
  baseURL: evolutionBaseUrl,
  headers: { apikey: process.env.EVOLUTION_API_KEY },
  timeout: 20000
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const processedMessageIds = new Set();
const recentBotFingerprints = new Map();
const leadFlowCooldown = new Map();
const pendingFollowUps = new Map();
const mutedGroupsCache = new Map();
const groupNamesCache = new Map();
const connectedInstances = new Set();
const ownerPhoneByInstance = new Map();
const syncingGroupsByInstance = new Set();
const lastGroupSyncByInstance = new Map();

const FULL_PERMISSIONS = {
  view_all_chats: true,
  manage_flows: true,
  send_broadcast: true,
  manage_tags: true,
  manage_members: true,
  manage_whatsapp: true,
  view_metrics: true
};

const DEFAULT_SELLER_PERMISSIONS = {
  view_all_chats: false,
  manage_flows: false,
  send_broadcast: false,
  manage_tags: true,
  manage_members: false,
  manage_whatsapp: false,
  view_metrics: false
};

function generateInviteCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = 'RLY-';
  for (let i = 0; i < 6; i++) {
    code += chars[crypto.randomInt(0, chars.length)];
  }
  return code;
}

function generateInstanceName(companyName) {
  const slug =
    String(companyName || 'empresa')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 14) || 'empresa';
  const suffix = crypto.randomBytes(3).toString('hex');
  return `rf_${slug}_${suffix}`;
}

function normalizeTargetKey(phone) {
  const raw = String(phone || '').trim();
  if (raw.endsWith('@g.us') || raw.endsWith('@lid')) return raw;
  return raw.replace(/\D/g, '');
}

function markMessageAsProcessed(msgId) {
  if (!msgId) return;
  processedMessageIds.add(msgId);
  setTimeout(() => processedMessageIds.delete(msgId), 120000);
}

function registerBotOutgoing(instanceName, phone, text) {
  const cleanPhone = normalizeTargetKey(phone);
  const cleanText = String(text || '').trim();
  if (!cleanPhone || !cleanText) return;
  const key = `${instanceName}:${cleanPhone}:${cleanText}`;
  recentBotFingerprints.set(key, Date.now());
  setTimeout(() => recentBotFingerprints.delete(key), 30000);
}

function isBotEcho(instanceName, phone, text) {
  const cleanPhone = normalizeTargetKey(phone);
  const cleanText = String(text || '').trim();
  if (!cleanPhone || !cleanText) return false;
  const key = `${instanceName}:${cleanPhone}:${cleanText}`;
  const sentAt = recentBotFingerprints.get(key);
  if (!sentAt) return false;
  if (Date.now() - sentAt < 30000) {
    recentBotFingerprints.delete(key);
    return true;
  }
  return false;
}

function formatQrBase64(raw) {
  if (!raw) return null;
  return raw.startsWith('data:image') ? raw : `data:image/png;base64,${raw}`;
}

async function syncMembershipRecord({ userId, companyId, roleId = null, roleName = null }) {
  if (!userId || !companyId) return;
  try {
    await supabase.from('company_members').upsert(
      {
        user_id: userId,
        company_id: companyId,
        role_id: roleId,
        role_name: roleName
      },
      { onConflict: 'user_id,company_id' }
    );
  } catch {
    // ignora silenciosamente caso a tabela ainda esteja sendo provisionada
  }
}

// Adapta o insert/update automaticamente às colunas existentes na tabela profiles
async function upsertProfileSafe(payload) {
  const cleanPayload = { ...payload };
  const { data: existing } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', cleanPayload.id)
    .maybeSingle();

  for (let attempt = 0; attempt < 6; attempt++) {
    let res;
    if (existing) {
      const updateFields = { ...cleanPayload };
      delete updateFields.id;
      res = await supabase
        .from('profiles')
        .update(updateFields)
        .eq('id', cleanPayload.id)
        .select()
        .single();
    } else {
      res = await supabase
        .from('profiles')
        .insert(cleanPayload)
        .select()
        .single();
    }

    if (!res.error) return res.data;

    const msg = String(res.error.message || '');
    const missingColMatch = msg.match(/Could not find the '([^']+)' column/i);
    if (missingColMatch) {
      delete cleanPayload[missingColMatch[1]];
      continue;
    }

    const notNullMatch = msg.match(/null value in column "([^"]+)"/i);
    if (notNullMatch) {
      const col = notNullMatch[1];
      if (col === 'sector_id' && cleanPayload.company_id) {
        const { data: sec } = await supabase
          .from('sectors')
          .select('id')
          .eq('company_id', cleanPayload.company_id)
          .limit(1)
          .maybeSingle();
        cleanPayload[col] = sec?.id || null;
      } else {
        cleanPayload[col] = '';
      }
      continue;
    }

    throw new Error(`Erro ao salvar perfil do usuário: ${msg}`);
  }

  throw new Error('Não foi possível salvar o perfil do usuário.');
}

// ================= AUTENTICAÇÃO E CONTEXTO MULTIEMPRESAS =================
async function getAuthContext(req, { requireCompany = true } = {}) {
  const authHeader = String(req.headers.authorization || '');
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (!token) {
    const err = new Error('Sessão expirada. Faça login novamente.');
    err.status = 401;
    throw err;
  }

  const { data: userData, error: authErr } = await supabase.auth.getUser(token);
  if (authErr || !userData?.user) {
    const err = new Error('Token inválido ou expirado. Faça login novamente.');
    err.status = 401;
    throw err;
  }

  const user = userData.user;
  const fallbackName =
    user.user_metadata?.full_name ||
    String(user.email || 'Usuário').split('@')[0];

  let { data: profile } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle();

  if (!profile) {
    profile = await upsertProfileSafe({
      id: user.id,
      full_name: fallbackName,
      email: user.email || ''
    });
  }

  // Se o perfil ainda não tem company_id ativo, busca vínculo em company_members ou empresa própria
  if (!profile.company_id) {
    const { data: memberLink } = await supabase
      .from('company_members')
      .select('company_id, role_id, role_name')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (memberLink?.company_id) {
      profile = await upsertProfileSafe({
        id: user.id,
        full_name: profile.full_name || fallbackName,
        email: user.email || profile.email || '',
        company_id: memberLink.company_id,
        role_id: memberLink.role_id || null,
        role_name: memberLink.role_name || null
      });
    }
  }

  if (!profile.company_id) {
    const { data: ownedCompany } = await supabase
      .from('companies')
      .select('*')
      .eq('owner_id', user.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (ownedCompany) {
      let { data: socioRole } = await supabase
        .from('company_roles')
        .select('*')
        .eq('company_id', ownedCompany.id)
        .eq('slug', 'socio')
        .maybeSingle();

      if (!socioRole) {
        const { data: createdSocio } = await supabase
          .from('company_roles')
          .insert({
            company_id: ownedCompany.id,
            name: 'Sócio',
            slug: 'socio',
            color: '#10b981',
            is_system: true,
            permissions: FULL_PERMISSIONS
          })
          .select()
          .single();
        socioRole = createdSocio;
      }

      profile = await upsertProfileSafe({
        id: user.id,
        full_name: profile.full_name || fallbackName,
        email: user.email || profile.email || '',
        company_id: ownedCompany.id,
        role_id: socioRole?.id || null,
        role_name: socioRole?.name || 'Sócio'
      });
    }
  }

  if (!profile.company_id) {
    if (requireCompany) {
      const err = new Error('Você ainda não está vinculado a nenhuma empresa.');
      err.status = 403;
      throw err;
    }
    return {
      user,
      profile,
      company: null,
      role: null,
      permissions: DEFAULT_SELLER_PERMISSIONS
    };
  }

  const { data: company } = await supabase
    .from('companies')
    .select('*')
    .eq('id', profile.company_id)
    .maybeSingle();

  if (!company) {
    profile = await upsertProfileSafe({
      id: user.id,
      full_name: profile.full_name || fallbackName,
      email: user.email || profile.email || '',
      company_id: null,
      role_id: null,
      role_name: null
    });

    if (requireCompany) {
      const err = new Error('Empresa não encontrada. Crie ou entre em uma empresa.');
      err.status = 403;
      throw err;
    }
    return {
      user,
      profile,
      company: null,
      role: null,
      permissions: DEFAULT_SELLER_PERMISSIONS
    };
  }

  let role = null;
  if (profile.role_id) {
    const { data: roleData } = await supabase
      .from('company_roles')
      .select('*')
      .eq('id', profile.role_id)
      .maybeSingle();
    role = roleData || null;
  }

  const isOwner = company.owner_id === user.id || role?.slug === 'socio';
  const permissions = isOwner
    ? FULL_PERMISSIONS
    : { ...DEFAULT_SELLER_PERMISSIONS, ...(role?.permissions || {}) };

  await syncMembershipRecord({
    userId: user.id,
    companyId: company.id,
    roleId: role?.id || profile.role_id || null,
    roleName: role?.name || profile.role_name || (isOwner ? 'Sócio' : 'Vendedor')
  });

  return {
    user,
    profile,
    company,
    role,
    isOwner,
    permissions
  };
}

async function resolveCompanyByInstance(instanceName) {
  const cleanName = String(instanceName || '').trim();
  if (cleanName) {
    const { data } = await supabase
      .from('companies')
      .select('*')
      .eq('instance_name', cleanName)
      .maybeSingle();
    if (data) return data;
  }

  const { data: firstCompany } = await supabase
    .from('companies')
    .select('*')
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  return firstCompany || null;
}

// ================= ROTAS DE CONTA, EMPRESA, CONVITES E CARGOS =================

app.post('/auth/register', async (req, res) => {
  const fullName = String(req.body?.fullName || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (!fullName || !email || password.length < 6) {
    return res.status(400).json({
      error: 'Preencha nome completo, e-mail válido e senha com no mínimo 6 caracteres.'
    });
  }

  try {
    const { data: created, error: createErr } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName }
    });

    if (createErr) {
      const msg = String(createErr.message || '').toLowerCase();
      if (msg.includes('already') || msg.includes('registered') || msg.includes('exists')) {
        return res.status(400).json({ error: 'Este e-mail já está cadastrado. Faça login.' });
      }
      throw new Error(createErr.message);
    }

    const userId = created.user.id;
    await upsertProfileSafe({
      id: userId,
      full_name: fullName,
      email,
      company_id: null,
      role_id: null,
      role_name: null
    });

    res.json({ success: true, userId });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/auth/me', async (req, res) => {
  try {
    const ctx = await getAuthContext(req, { requireCompany: false });
    res.json({
      user: { id: ctx.user.id, email: ctx.user.email },
      profile: ctx.profile,
      company: ctx.company,
      role: ctx.role,
      isOwner: Boolean(ctx.isOwner),
      permissions: ctx.permissions
    });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.get('/companies/my', async (req, res) => {
  try {
    const ctx = await getAuthContext(req, { requireCompany: false });

    if (ctx.company?.id) {
      await syncMembershipRecord({
        userId: ctx.user.id,
        companyId: ctx.company.id,
        roleId: ctx.role?.id || ctx.profile?.role_id || null,
        roleName: ctx.role?.name || ctx.profile?.role_name || (ctx.isOwner ? 'Sócio' : 'Vendedor')
      });
    }

    const { data: ownedCompanies } = await supabase
      .from('companies')
      .select('id')
      .eq('owner_id', ctx.user.id);

    for (const oc of ownedCompanies || []) {
      const { data: socioRole } = await supabase
        .from('company_roles')
        .select('id, name')
        .eq('company_id', oc.id)
        .eq('slug', 'socio')
        .maybeSingle();

      await supabase.from('company_members').upsert(
        {
          user_id: ctx.user.id,
          company_id: oc.id,
          role_id: socioRole?.id || null,
          role_name: socioRole?.name || 'Sócio'
        },
        { onConflict: 'user_id,company_id', ignoreDuplicates: true }
      );
    }

    const { data: memberships } = await supabase
      .from('company_members')
      .select('company_id, role_id, role_name')
      .eq('user_id', ctx.user.id);

    const companyIds = Array.from(new Set((memberships || []).map((m) => m.company_id)));
    if (companyIds.length === 0) {
      return res.json({ companies: [] });
    }

    const { data: companiesList } = await supabase
      .from('companies')
      .select('id, name, invite_code, owner_id')
      .in('id', companyIds)
      .order('name', { ascending: true });

    const enriched = (companiesList || []).map((c) => {
      const m = (memberships || []).find((item) => item.company_id === c.id);
      return {
        ...c,
        role_id: m?.role_id || null,
        role_name: m?.role_name || (c.owner_id === ctx.user.id ? 'Sócio' : 'Vendedor'),
        is_owner: c.owner_id === ctx.user.id
      };
    });

    res.json({ companies: enriched });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.post('/company/switch', async (req, res) => {
  const companyId = String(req.body?.companyId || '').trim();
  if (!companyId) {
    return res.status(400).json({ error: 'Informe a empresa desejada.' });
  }

  try {
    const ctx = await getAuthContext(req, { requireCompany: false });

    const [{ data: membership }, { data: targetCompany }] = await Promise.all([
      supabase
        .from('company_members')
        .select('*')
        .eq('user_id', ctx.user.id)
        .eq('company_id', companyId)
        .maybeSingle(),
      supabase
        .from('companies')
        .select('id, owner_id')
        .eq('id', companyId)
        .maybeSingle()
    ]);

    if (!targetCompany || (!membership && targetCompany.owner_id !== ctx.user.id)) {
      return res.status(403).json({ error: 'Você não tem acesso a esta empresa.' });
    }

    let roleId = membership?.role_id || null;
    let roleName =
      membership?.role_name || (targetCompany.owner_id === ctx.user.id ? 'Sócio' : 'Vendedor');

    if (!roleId) {
      const targetSlug = targetCompany.owner_id === ctx.user.id ? 'socio' : 'vendedor';
      const { data: defaultRole } = await supabase
        .from('company_roles')
        .select('id, name')
        .eq('company_id', companyId)
        .eq('slug', targetSlug)
        .maybeSingle();

      if (defaultRole) {
        roleId = defaultRole.id;
        roleName = defaultRole.name;
      }
    }

    await syncMembershipRecord({
      userId: ctx.user.id,
      companyId,
      roleId,
      roleName
    });

    await upsertProfileSafe({
      id: ctx.user.id,
      full_name:
        ctx.profile?.full_name ||
        ctx.user.user_metadata?.full_name ||
        String(ctx.user.email || '').split('@')[0],
      email: ctx.user.email || '',
      company_id: companyId,
      role_id: roleId,
      role_name: roleName
    });

    res.json({ success: true });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.post('/company/create', async (req, res) => {
  try {
    const ctx = await getAuthContext(req, { requireCompany: false });
    const companyName = String(req.body?.companyName || '').trim();

    if (!companyName || companyName.length < 2) {
      return res.status(400).json({ error: 'Informe o nome da empresa.' });
    }

    if (ctx.company?.id) {
      await syncMembershipRecord({
        userId: ctx.user.id,
        companyId: ctx.company.id,
        roleId: ctx.role?.id || ctx.profile?.role_id || null,
        roleName: ctx.role?.name || ctx.profile?.role_name || (ctx.isOwner ? 'Sócio' : 'Vendedor')
      });
    }

    const { count: existingCompaniesCount } = await supabase
      .from('companies')
      .select('*', { count: 'exact', head: true });

    let inviteCode = generateInviteCode();
    for (let i = 0; i < 5; i++) {
      const { data: clash } = await supabase
        .from('companies')
        .select('id')
        .eq('invite_code', inviteCode)
        .maybeSingle();
      if (!clash) break;
      inviteCode = generateInviteCode();
    }

    const instanceName =
      (existingCompaniesCount || 0) === 0 && process.env.INSTANCE_NAME
        ? process.env.INSTANCE_NAME
        : generateInstanceName(companyName);

    const { data: newCompany, error: compErr } = await supabase
      .from('companies')
      .insert({
        name: companyName,
        invite_code: inviteCode,
        instance_name: instanceName,
        owner_id: ctx.user.id
      })
      .select()
      .single();

    if (compErr || !newCompany) {
      throw new Error(compErr?.message || 'Erro ao criar empresa.');
    }

    const { data: createdRoles, error: rolesErr } = await supabase
      .from('company_roles')
      .insert([
        {
          company_id: newCompany.id,
          name: 'Sócio',
          slug: 'socio',
          color: '#10b981',
          is_system: true,
          permissions: FULL_PERMISSIONS
        },
        {
          company_id: newCompany.id,
          name: 'Gerente',
          slug: 'gerente',
          color: '#6366f1',
          is_system: false,
          permissions: {
            view_all_chats: true,
            manage_flows: true,
            send_broadcast: true,
            manage_tags: true,
            manage_members: false,
            manage_whatsapp: false,
            view_metrics: true
          }
        },
        {
          company_id: newCompany.id,
          name: 'Vendedor',
          slug: 'vendedor',
          color: '#0ea5e9',
          is_system: true,
          permissions: DEFAULT_SELLER_PERMISSIONS
        }
      ])
      .select();

    if (rolesErr) {
      throw new Error(rolesErr.message);
    }

    const socioRole = (createdRoles || []).find((r) => r.slug === 'socio') || createdRoles[0];

    await supabase.from('sectors').insert({
      name: 'Vendas',
      company_id: newCompany.id
    });

    await syncMembershipRecord({
      userId: ctx.user.id,
      companyId: newCompany.id,
      roleId: socioRole.id,
      roleName: socioRole.name
    });

    await upsertProfileSafe({
      id: ctx.user.id,
      full_name:
        ctx.profile?.full_name ||
        ctx.user.user_metadata?.full_name ||
        String(ctx.user.email || '').split('@')[0],
      email: ctx.user.email || '',
      company_id: newCompany.id,
      role_id: socioRole.id,
      role_name: socioRole.name
    });

    if ((existingCompaniesCount || 0) === 0) {
      await supabase.from('sectors').update({ company_id: newCompany.id }).is('company_id', null);
      await supabase.from('leads').update({ company_id: newCompany.id }).is('company_id', null);
      await supabase.from('messages').update({ company_id: newCompany.id }).is('company_id', null);
      await supabase.from('tags').update({ company_id: newCompany.id }).is('company_id', null);
      await supabase.from('contact_groups').update({ company_id: newCompany.id }).is('company_id', null);
      await supabase.from('flows').update({ company_id: newCompany.id }).is('company_id', null);
      await supabase.from('flow_logs').update({ company_id: newCompany.id }).is('company_id', null);
    }

    res.json({
      success: true,
      company: newCompany,
      role: socioRole,
      permissions: FULL_PERMISSIONS
    });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

app.post('/company/join', async (req, res) => {
  try {
    const ctx = await getAuthContext(req, { requireCompany: false });
    const inviteCode = String(req.body?.inviteCode || '').trim().toUpperCase();

    if (!inviteCode) {
      return res.status(400).json({ error: 'Digite o código de convite da empresa.' });
    }

    if (ctx.company?.id) {
      await syncMembershipRecord({
        userId: ctx.user.id,
        companyId: ctx.company.id,
        roleId: ctx.role?.id || ctx.profile?.role_id || null,
        roleName: ctx.role?.name || ctx.profile?.role_name || (ctx.isOwner ? 'Sócio' : 'Vendedor')
      });
    }

    const { data: company } = await supabase
      .from('companies')
      .select('*')
      .eq('invite_code', inviteCode)
      .maybeSingle();

    if (!company) {
      return res.status(404).json({ error: 'Código de convite inválido ou não encontrado.' });
    }

    const { data: existingMembership } = await supabase
      .from('company_members')
      .select('*')
      .eq('user_id', ctx.user.id)
      .eq('company_id', company.id)
      .maybeSingle();

    if (existingMembership || company.owner_id === ctx.user.id) {
      let currentRole = null;
      if (existingMembership?.role_id) {
        const { data: rData } = await supabase
          .from('company_roles')
          .select('*')
          .eq('id', existingMembership.role_id)
          .maybeSingle();
        currentRole = rData;
      }

      const isOwner = company.owner_id === ctx.user.id || currentRole?.slug === 'socio';
      const roleName =
        currentRole?.name ||
        existingMembership?.role_name ||
        (isOwner ? 'Sócio' : 'Vendedor');

      await upsertProfileSafe({
        id: ctx.user.id,
        full_name:
          ctx.profile?.full_name ||
          ctx.user.user_metadata?.full_name ||
          String(ctx.user.email || '').split('@')[0],
        email: ctx.user.email || '',
        company_id: company.id,
        role_id: currentRole?.id || existingMembership?.role_id || null,
        role_name: roleName
      });

      return res.json({
        success: true,
        company,
        role: currentRole || { name: roleName, slug: isOwner ? 'socio' : 'vendedor' },
        permissions: isOwner
          ? FULL_PERMISSIONS
          : { ...DEFAULT_SELLER_PERMISSIONS, ...(currentRole?.permissions || {}) }
      });
    }

    let { data: sellerRole } = await supabase
      .from('company_roles')
      .select('*')
      .eq('company_id', company.id)
      .eq('slug', 'vendedor')
      .maybeSingle();

    if (!sellerRole) {
      const { data: createdSeller } = await supabase
        .from('company_roles')
        .insert({
          company_id: company.id,
          name: 'Vendedor',
          slug: 'vendedor',
          color: '#0ea5e9',
          is_system: true,
          permissions: DEFAULT_SELLER_PERMISSIONS
        })
        .select()
        .single();
      sellerRole = createdSeller;
    }

    await syncMembershipRecord({
      userId: ctx.user.id,
      companyId: company.id,
      roleId: sellerRole.id,
      roleName: sellerRole.name
    });

    await upsertProfileSafe({
      id: ctx.user.id,
      full_name:
        ctx.profile?.full_name ||
        ctx.user.user_metadata?.full_name ||
        String(ctx.user.email || '').split('@')[0],
      email: ctx.user.email || '',
      company_id: company.id,
      role_id: sellerRole.id,
      role_name: sellerRole.name
    });

    res.json({
      success: true,
      company,
      role: sellerRole,
      permissions: sellerRole.permissions
    });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

app.post('/company/regenerate-invite', async (req, res) => {
  try {
    const ctx = await getAuthContext(req);
    if (!ctx.permissions.manage_members && !ctx.isOwner) {
      return res.status(403).json({ error: 'Sem permissão para alterar o código de convite.' });
    }

    const newCode = generateInviteCode();
    const { data: updated, error } = await supabase
      .from('companies')
      .update({ invite_code: newCode })
      .eq('id', ctx.company.id)
      .select()
      .single();

    if (error) throw new Error(error.message);
    res.json({ success: true, invite_code: updated.invite_code });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.get('/company/team', async (req, res) => {
  try {
    const ctx = await getAuthContext(req);

    const [{ data: activeProfiles }, { data: membershipRows }, { data: roles }] = await Promise.all([
      supabase
        .from('profiles')
        .select('*')
        .eq('company_id', ctx.company.id)
        .order('created_at', { ascending: true }),
      supabase
        .from('company_members')
        .select('user_id, role_id, role_name')
        .eq('company_id', ctx.company.id),
      supabase
        .from('company_roles')
        .select('*')
        .eq('company_id', ctx.company.id)
        .order('created_at', { ascending: true })
    ]);

    const memberMap = new Map();
    for (const p of activeProfiles || []) {
      memberMap.set(p.id, p);
    }

    const missingIds = (membershipRows || [])
      .map((m) => m.user_id)
      .filter((id) => id && !memberMap.has(id));

    if (missingIds.length > 0) {
      const { data: extraProfiles } = await supabase
        .from('profiles')
        .select('*')
        .in('id', missingIds);

      for (const ep of extraProfiles || []) {
        const m = (membershipRows || []).find((row) => row.user_id === ep.id);
        memberMap.set(ep.id, {
          ...ep,
          role_id: m?.role_id || ep.role_id,
          role_name: m?.role_name || ep.role_name
        });
      }
    }

    res.json({
      company: ctx.company,
      members: Array.from(memberMap.values()),
      roles: roles || []
    });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.post('/company/roles', async (req, res) => {
  try {
    const ctx = await getAuthContext(req);
    if (!ctx.permissions.manage_members && !ctx.isOwner) {
      return res.status(403).json({ error: 'Apenas sócios ou gestores podem criar cargos.' });
    }

    const name = String(req.body?.name || '').trim();
    const color = String(req.body?.color || '#6366f1').trim();
    const rawPerms = req.body?.permissions || {};

    if (!name) {
      return res.status(400).json({ error: 'Informe o nome do cargo.' });
    }

    const slug =
      name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'cargo';

    const { data: created, error } = await supabase
      .from('company_roles')
      .insert({
        company_id: ctx.company.id,
        name,
        slug,
        color,
        is_system: false,
        permissions: { ...DEFAULT_SELLER_PERMISSIONS, ...rawPerms }
      })
      .select()
      .single();

    if (error) throw new Error(error.message);
    res.json({ success: true, role: created });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.put('/company/roles/:roleId', async (req, res) => {
  try {
    const ctx = await getAuthContext(req);
    if (!ctx.permissions.manage_members && !ctx.isOwner) {
      return res.status(403).json({ error: 'Sem permissão para editar cargos.' });
    }

    const { roleId } = req.params;
    const { data: targetRole } = await supabase
      .from('company_roles')
      .select('*')
      .eq('id', roleId)
      .eq('company_id', ctx.company.id)
      .maybeSingle();

    if (!targetRole) {
      return res.status(404).json({ error: 'Cargo não encontrado.' });
    }

    const nextName = String(req.body?.name || targetRole.name).trim();
    const nextColor = String(req.body?.color || targetRole.color).trim();
    const nextPermissions =
      targetRole.slug === 'socio'
        ? FULL_PERMISSIONS
        : { ...targetRole.permissions, ...(req.body?.permissions || {}) };

    const { data: updated, error } = await supabase
      .from('company_roles')
      .update({
        name: nextName,
        color: nextColor,
        permissions: nextPermissions
      })
      .eq('id', roleId)
      .eq('company_id', ctx.company.id)
      .select()
      .single();

    if (error) throw new Error(error.message);

    await Promise.all([
      supabase
        .from('profiles')
        .update({ role_name: nextName })
        .eq('company_id', ctx.company.id)
        .eq('role_id', roleId),
      supabase
        .from('company_members')
        .update({ role_name: nextName })
        .eq('company_id', ctx.company.id)
        .eq('role_id', roleId)
    ]);

    res.json({ success: true, role: updated });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.delete('/company/roles/:roleId', async (req, res) => {
  try {
    const ctx = await getAuthContext(req);
    if (!ctx.permissions.manage_members && !ctx.isOwner) {
      return res.status(403).json({ error: 'Sem permissão para excluir cargos.' });
    }

    const { roleId } = req.params;
    const { data: targetRole } = await supabase
      .from('company_roles')
      .select('*')
      .eq('id', roleId)
      .eq('company_id', ctx.company.id)
      .maybeSingle();

    if (!targetRole) {
      return res.status(404).json({ error: 'Cargo não encontrado.' });
    }
    if (targetRole.is_system) {
      return res.status(400).json({ error: 'Cargos padrão (Sócio e Vendedor) não podem ser excluídos.' });
    }

    const { data: sellerRole } = await supabase
      .from('company_roles')
      .select('*')
      .eq('company_id', ctx.company.id)
      .eq('slug', 'vendedor')
      .maybeSingle();

    if (sellerRole) {
      await Promise.all([
        supabase
          .from('profiles')
          .update({ role_id: sellerRole.id, role_name: sellerRole.name })
          .eq('company_id', ctx.company.id)
          .eq('role_id', roleId),
        supabase
          .from('company_members')
          .update({ role_id: sellerRole.id, role_name: sellerRole.name })
          .eq('company_id', ctx.company.id)
          .eq('role_id', roleId)
      ]);
    }

    await supabase
      .from('company_roles')
      .delete()
      .eq('id', roleId)
      .eq('company_id', ctx.company.id);

    res.json({ success: true });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.put('/company/members/:memberId/role', async (req, res) => {
  try {
    const ctx = await getAuthContext(req);
    if (!ctx.permissions.manage_members && !ctx.isOwner) {
      return res.status(403).json({ error: 'Sem permissão para alterar cargos de membros.' });
    }

    const { memberId } = req.params;
    const { roleId } = req.body;

    if (memberId === ctx.company.owner_id) {
      return res.status(400).json({ error: 'O sócio fundador não pode ter seu cargo rebaixado.' });
    }

    const [{ data: member }, { data: membership }, { data: role }] = await Promise.all([
      supabase
        .from('profiles')
        .select('*')
        .eq('id', memberId)
        .maybeSingle(),
      supabase
        .from('company_members')
        .select('*')
        .eq('user_id', memberId)
        .eq('company_id', ctx.company.id)
        .maybeSingle(),
      supabase
        .from('company_roles')
        .select('*')
        .eq('id', roleId)
        .eq('company_id', ctx.company.id)
        .maybeSingle()
    ]);

    if (!member || (member.company_id !== ctx.company.id && !membership)) {
      return res.status(404).json({ error: 'Membro não encontrado na empresa.' });
    }
    if (!role) return res.status(404).json({ error: 'Cargo não encontrado.' });

    await syncMembershipRecord({
      userId: memberId,
      companyId: ctx.company.id,
      roleId: role.id,
      roleName: role.name
    });

    if (member.company_id === ctx.company.id) {
      const { error } = await supabase
        .from('profiles')
        .update({
          role_id: role.id,
          role_name: role.name
        })
        .eq('id', memberId)
        .eq('company_id', ctx.company.id);

      if (error) throw new Error(error.message);
    }

    res.json({ success: true });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.delete('/company/members/:memberId', async (req, res) => {
  try {
    const ctx = await getAuthContext(req);
    if (!ctx.permissions.manage_members && !ctx.isOwner) {
      return res.status(403).json({ error: 'Sem permissão para remover membros.' });
    }

    const { memberId } = req.params;
    if (memberId === ctx.company.owner_id) {
      return res.status(400).json({ error: 'Não é possível remover o sócio fundador da empresa.' });
    }
    if (memberId === ctx.user.id) {
      return res.status(400).json({ error: 'Você não pode remover a si mesmo.' });
    }

    const [{ data: member }, { data: membership }] = await Promise.all([
      supabase.from('profiles').select('id, company_id').eq('id', memberId).maybeSingle(),
      supabase
        .from('company_members')
        .select('id')
        .eq('user_id', memberId)
        .eq('company_id', ctx.company.id)
        .maybeSingle()
    ]);

    if (!member || (member.company_id !== ctx.company.id && !membership)) {
      return res.status(404).json({ error: 'Membro não encontrado.' });
    }

    await supabase
      .from('leads')
      .update({ assigned_to: null })
      .eq('company_id', ctx.company.id)
      .eq('assigned_to', memberId);

    await supabase
      .from('company_members')
      .delete()
      .eq('user_id', memberId)
      .eq('company_id', ctx.company.id);

    if (member.company_id === ctx.company.id) {
      const { data: fallbackMembership } = await supabase
        .from('company_members')
        .select('company_id, role_id, role_name')
        .eq('user_id', memberId)
        .limit(1)
        .maybeSingle();

      const { error } = await supabase
        .from('profiles')
        .update({
          company_id: fallbackMembership?.company_id || null,
          role_id: fallbackMembership?.role_id || null,
          role_name: fallbackMembership?.role_name || null
        })
        .eq('id', memberId);

      if (error) throw new Error(error.message);
    }

    res.json({ success: true });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// ================= GRUPOS DO WHATSAPP (POR INSTÂNCIA E EMPRESA) =================
function isChatMuted(chatObj) {
  if (!chatObj || typeof chatObj !== 'object') return false;
  if (chatObj.isMuted === true || chatObj.muted === true) return true;

  const rawMute =
    chatObj.muteEndTime ??
    chatObj.mute ??
    chatObj.muteExpiration ??
    chatObj.conversationMuteEndTime ??
    null;

  if (rawMute === null || rawMute === undefined || rawMute === 0 || rawMute === '0' || rawMute === false) {
    return false;
  }
  if (rawMute === -1 || rawMute === '-1') return true;

  const numeric = Number(rawMute);
  if (!Number.isNaN(numeric) && numeric > 0) {
    const expiresAtMs = numeric < 1e12 ? numeric * 1000 : numeric;
    return expiresAtMs > Date.now();
  }
  return false;
}

async function fetchAllEvolutionChats(instanceName) {
  try {
    const { data } = await evoApi.post(`/chat/findChats/${instanceName}`, {});
    if (Array.isArray(data)) return data;
    if (Array.isArray(data?.chats)) return data.chats;
  } catch {
    // tenta fallback GET
  }

  try {
    const { data } = await evoApi.get(`/chat/findChats/${instanceName}`);
    if (Array.isArray(data)) return data;
    if (Array.isArray(data?.chats)) return data.chats;
  } catch {
    // ignora
  }

  return [];
}

async function fetchGroupSubject(instanceName, groupJid) {
  const cacheKey = `${instanceName}:${groupJid}`;
  if (groupNamesCache.has(cacheKey)) {
    return groupNamesCache.get(cacheKey);
  }

  try {
    const { data } = await evoApi.get(
      `/group/findGroupInfos/${instanceName}?groupJid=${encodeURIComponent(groupJid)}`
    );
    const subject = String(data?.subject || data?.name || '').trim();
    if (subject) {
      groupNamesCache.set(cacheKey, subject);
      return subject;
    }
  } catch {
    // ignora
  }

  return '';
}

async function getGroupInfoAndMuteStatus(instanceName, groupJid, forceRefresh = false) {
  const cacheKey = `${instanceName}:${groupJid}`;
  const cachedMute = mutedGroupsCache.get(cacheKey);
  const cacheValid = !forceRefresh && cachedMute && Date.now() - cachedMute.checkedAt < 60000;

  let isMuted = cacheValid ? cachedMute.isMuted : false;
  let subject = groupNamesCache.get(cacheKey) || '';

  if (!cacheValid || !subject) {
    const chats = await fetchAllEvolutionChats(instanceName);
    const matchedChat = chats.find((c) => (c.remoteJid || c.id || c.jid) === groupJid);

    if (matchedChat) {
      isMuted = isChatMuted(matchedChat);
      mutedGroupsCache.set(cacheKey, { isMuted, checkedAt: Date.now() });

      const chatName = String(matchedChat.name || matchedChat.pushName || matchedChat.subject || '').trim();
      if (chatName && !chatName.endsWith('@g.us')) {
        subject = chatName;
        groupNamesCache.set(cacheKey, subject);
      }
    } else if (!cacheValid) {
      mutedGroupsCache.set(cacheKey, { isMuted: false, checkedAt: Date.now() });
    }
  }

  if (!subject) {
    subject = await fetchGroupSubject(instanceName, groupJid);
  }

  return {
    isMuted,
    subject: subject || 'Grupo WhatsApp'
  };
}

async function syncUnmutedGroups(company, force = false) {
  if (!company?.id || !company?.instance_name) return 0;
  const instanceName = company.instance_name;

  if (syncingGroupsByInstance.has(instanceName)) return 0;
  const lastAt = lastGroupSyncByInstance.get(instanceName) || 0;
  if (!force && Date.now() - lastAt < 60000) return 0;

  syncingGroupsByInstance.add(instanceName);
  lastGroupSyncByInstance.set(instanceName, Date.now());

  try {
    const chats = await fetchAllEvolutionChats(instanceName);
    const groupMetaMap = new Map();

    try {
      const { data: allGroups } = await evoApi.get(
        `/group/fetchAllGroups/${instanceName}?getParticipants=false`
      );
      if (Array.isArray(allGroups)) {
        for (const g of allGroups) {
          const gid = g.id || g.jid || g.remoteJid;
          if (gid && g.subject) {
            groupMetaMap.set(gid, String(g.subject).trim());
            groupNamesCache.set(`${instanceName}:${gid}`, String(g.subject).trim());
          }
        }
      }
    } catch {
      // segue usando os dados de findChats
    }

    const groupChats = chats.filter((c) => {
      const jid = String(c.remoteJid || c.id || c.jid || '');
      return jid.endsWith('@g.us');
    });

    if (groupChats.length === 0) return 0;

    const { data: defaultSector } = await supabase
      .from('sectors')
      .select('id')
      .eq('company_id', company.id)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();

    let syncedCount = 0;

    for (const chat of groupChats.slice(0, 40)) {
      const groupJid = String(chat.remoteJid || chat.id || chat.jid || '');
      const muted = isChatMuted(chat);
      mutedGroupsCache.set(`${instanceName}:${groupJid}`, { isMuted: muted, checkedAt: Date.now() });

      if (muted) continue;

      const resolvedName =
        groupMetaMap.get(groupJid) ||
        String(chat.name || chat.pushName || chat.subject || '').trim() ||
        (await fetchGroupSubject(instanceName, groupJid)) ||
        'Grupo WhatsApp';

      if (resolvedName && !resolvedName.endsWith('@g.us')) {
        groupNamesCache.set(`${instanceName}:${groupJid}`, resolvedName);
      }

      const { data: existingLead } = await supabase
        .from('leads')
        .select('id, name')
        .eq('company_id', company.id)
        .eq('phone', groupJid)
        .maybeSingle();

      if (!existingLead) {
        const { error } = await supabase.from('leads').insert({
          company_id: company.id,
          phone: groupJid,
          name: resolvedName,
          sector_id: defaultSector?.id || null,
          bot_paused: true,
          custom_fields: { is_group: true },
          flow_state: null
        });
        if (!error) syncedCount++;
      } else if (
        resolvedName !== 'Grupo WhatsApp' &&
        (existingLead.name === groupJid || existingLead.name === 'Grupo WhatsApp')
      ) {
        await supabase.from('leads').update({ name: resolvedName }).eq('id', existingLead.id);
      }
    }

    return syncedCount;
  } catch (err) {
    console.error('Aviso ao sincronizar grupos:', err.message);
    return 0;
  } finally {
    syncingGroupsByInstance.delete(instanceName);
  }
}

async function ensureMediaBucket() {
  try {
    const { data: buckets } = await supabase.storage.listBuckets();
    const exists = (buckets || []).some((b) => b.name === 'bot-media');
    if (!exists) {
      await supabase.storage.createBucket('bot-media', {
        public: true,
        fileSizeLimit: 52428800
      });
    }
  } catch (err) {
    console.error('Aviso ao verificar bucket bot-media:', err.message);
  }
}

async function logFlowEvent(companyId, flowId, leadId, triggerSource, status, details) {
  if (!flowId || !leadId) return;
  try {
    await supabase.from('flow_logs').insert({
      company_id: companyId || null,
      flow_id: flowId,
      lead_id: leadId,
      trigger_source: triggerSource || 'auto',
      status,
      details
    });
  } catch {
    // segue sem interromper o fluxo
  }
}

// ================= VARIÁVEIS, CONDIÇÕES & HORÁRIO =================
function sanitizeFieldName(raw) {
  return (
    String(raw || 'consumo')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_')
      .replace(/^_+|_+$/g, '') || 'consumo'
  );
}

function parseNumeric(val) {
  if (typeof val === 'number') return val;
  const cleaned = String(val || '')
    .replace(/[^\d,.-]/g, '')
    .replace(/\.(?=\d{3})/g, '')
    .replace(',', '.');
  const num = parseFloat(cleaned);
  return Number.isNaN(num) ? 0 : num;
}

function getLeadCustomFields(lead) {
  const raw = lead?.custom_fields;
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof raw === 'object' ? raw : {};
}

function interpolateVariables(template, lead) {
  if (!template) return '';
  const custom = getLeadCustomFields(lead);
  const fullName = String(lead?.name || lead?.phone || 'Cliente').trim();
  const firstName = fullName.split(/\s+/)[0] || fullName;

  return String(template).replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) => {
    const k = key.toLowerCase();
    if (k === 'nome') return fullName;
    if (k === 'primeiro_nome') return firstName;
    if (k === 'telefone') return String(lead?.phone || '');
    if (custom[k] !== undefined && custom[k] !== null && custom[k] !== '') {
      return String(custom[k]);
    }
    const foundKey = Object.keys(custom).find((ck) => ck.toLowerCase() === k);
    if (foundKey && custom[foundKey] !== undefined && custom[foundKey] !== '') {
      return String(custom[foundKey]);
    }
    return match;
  });
}

async function evaluateCondition(nodeData, lead) {
  const condType = nodeData.conditionType || 'field';

  if (condType === 'tag') {
    if (!nodeData.tagId) return false;
    const { data } = await supabase
      .from('lead_tags')
      .select('tag_id')
      .eq('lead_id', lead.id)
      .eq('tag_id', nodeData.tagId)
      .maybeSingle();
    return Boolean(data);
  }

  const fieldName = sanitizeFieldName(nodeData.fieldName || 'ultima_resposta');
  const custom = getLeadCustomFields(lead);
  let actualValue = '';

  if (fieldName === 'nome') actualValue = lead.name || '';
  else if (fieldName === 'telefone') actualValue = lead.phone || '';
  else actualValue = custom[fieldName] ?? '';

  const expectedValue = interpolateVariables(nodeData.value || '', lead);
  const operator = nodeData.operator || 'equals';

  const actualStr = String(actualValue).trim().toLowerCase();
  const expectedStr = String(expectedValue).trim().toLowerCase();

  switch (operator) {
    case 'equals':
      return actualStr === expectedStr;
    case 'not_equals':
      return actualStr !== expectedStr;
    case 'contains':
      return expectedStr !== '' && actualStr.includes(expectedStr);
    case 'starts_with':
      return expectedStr !== '' && actualStr.startsWith(expectedStr);
    case 'greater_than':
      return parseNumeric(actualValue) > parseNumeric(expectedValue);
    case 'less_than':
      return parseNumeric(actualValue) < parseNumeric(expectedValue);
    case 'is_empty':
      return actualStr === '';
    case 'is_not_empty':
      return actualStr !== '';
    default:
      return false;
  }
}

function isWithinBusinessHours(nodeData) {
  const days = Array.isArray(nodeData.days) && nodeData.days.length > 0 ? nodeData.days : [1, 2, 3, 4, 5];
  const startTime = String(nodeData.startTime || '08:00');
  const endTime = String(nodeData.endTime || '18:00');

  const now = new Date();
  const dayOfWeek = now.getDay();
  if (!days.includes(dayOfWeek)) return false;

  const toMinutes = (hhmm) => {
    const [h, m] = String(hhmm).split(':').map(Number);
    return (Number.isNaN(h) ? 0 : h) * 60 + (Number.isNaN(m) ? 0 : m);
  };

  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const startMin = toMinutes(startTime);
  const endMin = toMinutes(endTime);

  if (startMin <= endMin) {
    return currentMinutes >= startMin && currentMinutes <= endMin;
  }
  return currentMinutes >= startMin || currentMinutes <= endMin;
}

function clearLeadFollowUpTimer(leadId) {
  const existing = pendingFollowUps.get(leadId);
  if (existing) {
    clearTimeout(existing);
    pendingFollowUps.delete(leadId);
  }
}

function matchesKeywordRule(incomingText, rawKeywords, matchMode) {
  const text = String(incomingText || '').trim().toLowerCase();
  const mode = matchMode || 'contains';

  if (mode === 'any') return text.length > 0;

  const keywords = String(rawKeywords || '')
    .split(',')
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);

  if (keywords.length === 0) return false;

  return keywords.some((kw) => {
    if (mode === 'exact') return text === kw;
    if (mode === 'starts_with') return text.startsWith(kw);
    return text.includes(kw);
  });
}

function unwrapMessageContent(rawMsg) {
  let current = rawMsg;
  for (let i = 0; i < 6; i++) {
    if (!current || typeof current !== 'object') break;
    if (current.ephemeralMessage?.message) {
      current = current.ephemeralMessage.message;
      continue;
    }
    if (current.viewOnceMessage?.message) {
      current = current.viewOnceMessage.message;
      continue;
    }
    if (current.viewOnceMessageV2?.message) {
      current = current.viewOnceMessageV2.message;
      continue;
    }
    if (current.viewOnceMessageV2Extension?.message) {
      current = current.viewOnceMessageV2Extension.message;
      continue;
    }
    if (current.documentWithCaptionMessage?.message) {
      current = current.documentWithCaptionMessage.message;
      continue;
    }
    if (current.editedMessage?.message) {
      current = current.editedMessage.message;
      continue;
    }
    break;
  }
  return current;
}

function parseMessagePayload(rawMsgObj) {
  const msgObj = unwrapMessageContent(rawMsgObj);
  if (!msgObj) return null;

  if (msgObj.audioMessage) return { type: 'audio', text: '[Áudio]' };
  if (msgObj.imageMessage) return { type: 'image', text: msgObj.imageMessage.caption || '[Imagem]' };
  if (msgObj.videoMessage) return { type: 'video', text: msgObj.videoMessage.caption || '[Vídeo]' };
  if (msgObj.documentMessage) {
    const docName = msgObj.documentMessage.fileName || msgObj.documentMessage.title || 'Documento';
    const docCaption = String(msgObj.documentMessage.caption || '').trim();
    return { type: 'document', text: docCaption ? `${docName} — ${docCaption}` : docName };
  }
  if (msgObj.stickerMessage) return { type: 'image', text: '[Figurinha]' };
  if (msgObj.contactMessage || msgObj.contactsArrayMessage) {
    const contactName = msgObj.contactMessage?.displayName || 'Contato';
    return { type: 'text', text: `[Contato: ${contactName}]` };
  }
  if (msgObj.locationMessage || msgObj.liveLocationMessage) {
    return { type: 'text', text: '[Localização enviada]' };
  }

  const text =
    msgObj.conversation ||
    msgObj.extendedTextMessage?.text ||
    msgObj.buttonsResponseMessage?.selectedDisplayText ||
    msgObj.listResponseMessage?.title ||
    msgObj.templateButtonReplyMessage?.selectedDisplayText;

  if (!text) return null;
  return { type: 'text', text };
}

async function saveMessageSafe(payload) {
  const { error } = await supabase.from('messages').insert(payload);
  if (error) {
    console.error('Erro ao salvar mensagem no Supabase:', error.message);
    if (payload.media_type === 'document') {
      await supabase.from('messages').insert({
        ...payload,
        media_type: 'text',
        content: `📄 ${payload.content || 'Documento'}`
      });
    }
  }
}

async function refreshOwnerPhone(instanceName) {
  try {
    const { data } = await evoApi.get('/instance/fetchInstances');
    const list = Array.isArray(data) ? data : [];
    const current = list.find(
      (i) => (i.name || i.instance?.instanceName) === instanceName
    );
    const ownerJid = current?.ownerJid || current?.instance?.owner || '';
    if (ownerJid) {
      ownerPhoneByInstance.set(instanceName, ownerJid.split('@')[0].replace(/\D/g, ''));
    }
  } catch {
    // segue sem bloquear
  }
}

async function clearCompanyChatsData(company) {
  if (!company?.id) return;
  await supabase.from('flow_logs').delete().eq('company_id', company.id);
  await supabase.from('messages').delete().eq('company_id', company.id);

  const { data: companyLeads } = await supabase
    .from('leads')
    .select('id')
    .eq('company_id', company.id);
  const leadIds = (companyLeads || []).map((l) => l.id);
  if (leadIds.length > 0) {
    await supabase.from('lead_tags').delete().in('lead_id', leadIds);
  }
  await supabase.from('leads').delete().eq('company_id', company.id);
  console.log(`WhatsApp desconectado (${company.name}): conversas da empresa limpas.`);
}

async function ensureWebhook(instanceName) {
  try {
    await evoApi.post(`/webhook/set/${instanceName}`, {
      webhook: {
        enabled: true,
        url: `${(process.env.WEBHOOK_BASE_URL || 'http://host.docker.internal:4000').replace(/\/$/, '')}/webhook/${encodeURIComponent(instanceName)}`,
        webhookByEvents: false,
        webhookBase64: false,
        events: ['MESSAGES_UPSERT', 'CONNECTION_UPDATE', 'CHATS_UPSERT', 'CHATS_UPDATE']
      }
    });
    await refreshOwnerPhone(instanceName);
    console.log('Webhook conectado com sucesso à instância:', instanceName);
  } catch (err) {
    console.log(
      `Aguardando instância (${instanceName}) para vincular webhook...`,
      err.response?.status || err.message
    );
  }
}

app.get('/health', (req, res) => {
  res.json({
    ok: true,
    evolutionUrl: evolutionBaseUrl
  });
});

app.post('/sync-groups', async (req, res) => {
  try {
    const ctx = await getAuthContext(req);
    const synced = await syncUnmutedGroups(ctx.company, true);
    res.json({ success: true, synced });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.post('/upload-media', async (req, res) => {
  const { base64Data, fileName, mimeType } = req.body;
  if (!base64Data) {
    return res.status(400).json({ error: 'Nenhum arquivo recebido para upload.' });
  }

  try {
    await ensureMediaBucket();

    const base64Clean = String(base64Data).replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(base64Clean, 'base64');

    if (!buffer || buffer.length === 0) {
      return res.status(400).json({ error: 'O arquivo enviado está vazio (0 bytes).' });
    }

    const safeName =
      String(fileName || `midia_${Date.now()}`)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9._-]/g, '_') || `midia_${Date.now()}`;

    const storagePath = `${Date.now()}_${safeName}`;

    const { error: uploadErr } = await supabase.storage
      .from('bot-media')
      .upload(storagePath, buffer, {
        contentType: mimeType || 'application/octet-stream',
        upsert: true
      });

    if (uploadErr) {
      throw new Error(uploadErr.message);
    }

    const { data: pub } = supabase.storage.from('bot-media').getPublicUrl(storagePath);
    res.json({
      url: pub.publicUrl,
      fileName: safeName,
      mimeType: mimeType || 'application/octet-stream'
    });
  } catch (err) {
    console.error('Erro no upload de mídia:', err.message);
    res.status(500).json({ error: `Falha ao enviar arquivo: ${err.message}` });
  }
});

app.get('/qrcode', async (req, res) => {
  try {
    const ctx = await getAuthContext(req);
    const instanceName = ctx.company.instance_name;

    const stateRes = await evoApi
      .get(`/instance/connectionState/${instanceName}`)
      .catch(() => null);

    const currentState = stateRes?.data?.instance?.state;

    if (currentState === 'open') {
      connectedInstances.add(instanceName);
      await ensureWebhook(instanceName);
      syncUnmutedGroups(ctx.company, false).catch(() => null);
      return res.json({ connected: true, instanceName });
    }

    if (!ctx.permissions.manage_whatsapp && !ctx.isOwner) {
      return res.json({
        connected: false,
        restricted: true,
        error: 'WhatsApp desconectado. Solicite a um Sócio ou gestor para escanear o QR Code.'
      });
    }

    if (currentState === 'close') {
      if (connectedInstances.has(instanceName)) {
        connectedInstances.delete(instanceName);
        await clearCompanyChatsData(ctx.company);
      }
      await evoApi.delete(`/instance/delete/${instanceName}`).catch(() => null);
      await sleep(1000);
    }

    if (!currentState || currentState === 'close') {
      const createRes = await evoApi
        .post('/instance/create', {
          instanceName,
          qrcode: true,
          integration: 'WHATSAPP-BAILEYS'
        })
        .catch(() => null);

      await ensureWebhook(instanceName);

      const createdQr = formatQrBase64(
        createRes?.data?.qrcode?.base64 || createRes?.data?.base64
      );
      if (createdQr) {
        return res.json({ base64: createdQr, instanceName });
      }
    }

    for (let i = 0; i < 6; i++) {
      await sleep(1500);
      const connRes = await evoApi
        .get(`/instance/connect/${instanceName}`)
        .catch(() => null);

      if (connRes?.data?.instance?.state === 'open') {
        connectedInstances.add(instanceName);
        await ensureWebhook(instanceName);
        syncUnmutedGroups(ctx.company, false).catch(() => null);
        return res.json({ connected: true, instanceName });
      }

      const qr = formatQrBase64(connRes?.data?.base64 || connRes?.data?.qrcode?.base64);
      if (qr) {
        await ensureWebhook(instanceName);
        return res.json({ base64: qr, instanceName });
      }

      if (connRes?.data?.code) {
        const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(connRes.data.code)}`;
        await ensureWebhook(instanceName);
        return res.json({ base64: qrUrl, instanceName });
      }
    }

    res.status(504).json({ error: 'QR Code ainda gerando. Clique novamente em Atualizar QR Code.' });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.post('/disconnect', async (req, res) => {
  try {
    const ctx = await getAuthContext(req);
    if (!ctx.permissions.manage_whatsapp && !ctx.isOwner) {
      return res.status(403).json({ error: 'Sem permissão para desconectar o WhatsApp da empresa.' });
    }

    const instanceName = ctx.company.instance_name;
    await evoApi.delete(`/instance/logout/${instanceName}`).catch(() => null);
    await sleep(1500);
    await evoApi.delete(`/instance/delete/${instanceName}`).catch(() => null);
    await sleep(1000);

    const check = await evoApi
      .get(`/instance/connectionState/${instanceName}`)
      .catch(() => null);
    if (check?.data?.instance?.state === 'open') {
      await evoApi.post(`/instance/restart/${instanceName}`).catch(() => null);
      await evoApi.delete(`/instance/logout/${instanceName}`).catch(() => null);
      await sleep(1000);
      await evoApi.delete(`/instance/delete/${instanceName}`).catch(() => null);
    }

    connectedInstances.delete(instanceName);
    ownerPhoneByInstance.delete(instanceName);
    await clearCompanyChatsData(ctx.company);
    res.json({ success: true });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.post('/media-base64', async (req, res) => {
  const { messageKey } = req.body;
  if (!messageKey) return res.status(400).json({ error: 'Chave da mídia ausente' });

  try {
    const ctx = await getAuthContext(req);
    const { data } = await evoApi.post(
      `/chat/getBase64FromMediaMessage/${ctx.company.instance_name}`,
      {
        message: { key: messageKey },
        convertToMp4: false
      }
    );

    if (!data?.base64) {
      return res.status(404).json({ error: 'Mídia não encontrada na Evolution API.' });
    }

    res.json({
      base64: data.base64,
      mimetype: data.mimetype || ''
    });
  } catch (err) {
    console.error('Erro ao baixar mídia:', err.response?.data || err.message);
    res.status(err.status || 500).json({ error: 'Não foi possível carregar este arquivo.' });
  }
});

function inferMimeAndFileName(type, mediaUrl, customFileName, customMimeType) {
  const cleanUrl = String(mediaUrl || '').split('?')[0];
  const urlBaseName = cleanUrl.startsWith('http') ? cleanUrl.split('/').pop() || '' : '';

  const defaultByType = {
    image: { mime: 'image/jpeg', name: 'imagem.jpg' },
    video: { mime: 'video/mp4', name: 'video.mp4' },
    audio: { mime: 'audio/wav', name: 'audio.wav' },
    document: { mime: 'application/pdf', name: 'documento.pdf' }
  };

  const fallback = defaultByType[type] || defaultByType.document;
  const resolvedName = String(customFileName || urlBaseName || fallback.name).trim();

  if (customMimeType) {
    return { mimeType: customMimeType, fileName: resolvedName };
  }

  const lower = resolvedName.toLowerCase();
  if (lower.endsWith('.png')) return { mimeType: 'image/png', fileName: resolvedName };
  if (lower.endsWith('.webp')) return { mimeType: 'image/webp', fileName: resolvedName };
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return { mimeType: 'image/jpeg', fileName: resolvedName };
  if (lower.endsWith('.mp4')) return { mimeType: 'video/mp4', fileName: resolvedName };
  if (lower.endsWith('.mp3')) return { mimeType: 'audio/mpeg', fileName: resolvedName };
  if (lower.endsWith('.ogg') || lower.endsWith('.opus')) return { mimeType: 'audio/ogg', fileName: resolvedName };
  if (lower.endsWith('.wav')) return { mimeType: 'audio/wav', fileName: resolvedName };
  if (lower.endsWith('.pdf')) return { mimeType: 'application/pdf', fileName: resolvedName };
  if (lower.endsWith('.docx')) {
    return {
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      fileName: resolvedName
    };
  }
  if (lower.endsWith('.xlsx')) {
    return {
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      fileName: resolvedName
    };
  }

  return { mimeType: fallback.mime, fileName: resolvedName };
}

async function resolveMediaToBase64(mediaUrl) {
  const raw = String(mediaUrl || '').trim();
  if (!raw) return '';
  if (raw.startsWith('http://') || raw.startsWith('https://')) {
    const resp = await axios.get(raw, { responseType: 'arraybuffer', timeout: 25000 });
    return Buffer.from(resp.data).toString('base64');
  }
  return raw.replace(/^data:[^;]+;base64,/, '').trim();
}

async function sendWhatsAppMessage(instanceName, phone, type, content, mediaUrl, fileName = '', mimeType = '') {
  const rawTarget = String(phone || '').trim();
  const isJidTarget = rawTarget.endsWith('@g.us') || rawTarget.endsWith('@lid');

  let number = isJidTarget ? rawTarget : rawTarget.replace(/\D/g, '');
  if (!number) throw new Error('Telefone ou grupo do contato vazio ou inválido.');
  if (!isJidTarget && (number.length === 10 || number.length === 11)) {
    number = `55${number}`;
  }

  registerBotOutgoing(instanceName, number, content);

  try {
    let response;
    if (type === 'text') {
      response = await evoApi.post(`/message/sendText/${instanceName}`, {
        number,
        text: content,
        linkPreview: false
      });
    } else if (type === 'audio') {
      const audioBase64 = await resolveMediaToBase64(mediaUrl);
      if (!audioBase64) throw new Error('Arquivo de áudio vazio ou inacessível.');

      try {
        response = await evoApi.post(`/message/sendWhatsAppAudio/${instanceName}`, {
          number,
          audio: audioBase64
        });
      } catch {
        const meta = inferMimeAndFileName('audio', mediaUrl, fileName, mimeType);
        response = await evoApi.post(`/message/sendMedia/${instanceName}`, {
          number,
          mediatype: 'audio',
          mimetype: meta.mimeType,
          media: audioBase64,
          fileName: meta.fileName
        });
      }
    } else {
      const cleanMedia = String(mediaUrl || '').replace(/^data:[^;]+;base64,/, '').trim();
      const meta = inferMimeAndFileName(type, mediaUrl, fileName, mimeType);
      response = await evoApi.post(`/message/sendMedia/${instanceName}`, {
        number,
        mediatype: type,
        mimetype: meta.mimeType,
        caption: content || '',
        media: cleanMedia,
        fileName: meta.fileName
      });
    }

    const sentId = response?.data?.key?.id;
    markMessageAsProcessed(sentId);
  } catch (err) {
    const apiError =
      err.response?.data?.response?.message ||
      err.response?.data?.message ||
      err.response?.data?.error ||
      err.message;
    console.error(`Falha ao enviar (${type}) [${instanceName}] para ${number}:`, apiError);
    throw new Error(`Erro no WhatsApp para ${number}: ${JSON.stringify(apiError)}`);
  }
}

app.post('/leads/create', async (req, res) => {
  const rawName = String(req.body?.name || '').trim();
  const rawPhone = String(req.body?.phone || '').trim();
  const initialMessage = String(req.body?.initialMessage || '').trim();

  if (!rawPhone) {
    return res.status(400).json({ error: 'Informe o número de telefone com DDD.' });
  }

  let digits = rawPhone.replace(/\D/g, '');
  if (digits.length === 10 || digits.length === 11) {
    digits = `55${digits}`;
  }

  if (digits.length < 12) {
    return res.status(400).json({ error: 'Número inválido. Informe DDD + número completo.' });
  }

  try {
    const ctx = await getAuthContext(req);
    const instanceName = ctx.company.instance_name;

    let resolvedPhone = digits;
    let whatsappExists = true;

    try {
      const { data: checkData } = await evoApi.post(`/chat/whatsappNumbers/${instanceName}`, {
        numbers: [digits]
      });
      const list = Array.isArray(checkData) ? checkData : [];
      const found = list[0];

      if (found) {
        whatsappExists = Boolean(found.exists);
        if (found.jid) {
          resolvedPhone = String(found.jid).split('@')[0].replace(/\D/g, '') || digits;
        }
      }
    } catch {
      // Se a instância estiver offline ou não responder à checagem, segue com o número formatado
    }

    if (!whatsappExists) {
      return res.status(400).json({
        error: 'Este número não possui conta ativa no WhatsApp.'
      });
    }

    const displayName = rawName || resolvedPhone;

    let { data: lead } = await supabase
      .from('leads')
      .select('*')
      .eq('company_id', ctx.company.id)
      .eq('phone', resolvedPhone)
      .maybeSingle();

    if (lead) {
      if (rawName && lead.name !== rawName) {
        const { data: updatedLead } = await supabase
          .from('leads')
          .update({ name: rawName })
          .eq('id', lead.id)
          .select()
          .single();
        if (updatedLead) lead = updatedLead;
      }
    } else {
      const { data: defaultSector } = await supabase
        .from('sectors')
        .select('id')
        .eq('company_id', ctx.company.id)
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();

      const { data: createdLead, error: createErr } = await supabase
        .from('leads')
        .insert({
          company_id: ctx.company.id,
          phone: resolvedPhone,
          name: displayName,
          sector_id: defaultSector?.id || null,
          assigned_to: ctx.user.id,
          bot_paused: Boolean(initialMessage),
          custom_fields: rawName ? { nome: rawName } : {},
          flow_state: null
        })
        .select()
        .single();

      if (createErr || !createdLead) {
        throw new Error(createErr?.message || 'Erro ao cadastrar contato.');
      }
      lead = createdLead;
    }

    if (initialMessage) {
      const finalMsg = interpolateVariables(initialMessage, lead);
      await sendWhatsAppMessage(instanceName, resolvedPhone, 'text', finalMsg);
      await saveMessageSafe({
        company_id: ctx.company.id,
        lead_id: lead.id,
        sender_type: 'user',
        sender_id: ctx.user.id,
        content: finalMsg,
        media_type: 'text'
      });

      await supabase
        .from('leads')
        .update({ bot_paused: true, flow_state: null })
        .eq('id', lead.id);
    }

    res.json({ success: true, lead });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.post('/leads/import', async (req, res) => {
  const contacts = Array.isArray(req.body?.contacts) ? req.body.contacts : [];
  const tagId = req.body?.tagId ? String(req.body.tagId).trim() : '';
  const verifyWhatsapp = Boolean(req.body?.verifyWhatsapp);

  if (contacts.length === 0) {
    return res.status(400).json({ error: 'Envie ao menos um contato válido na lista.' });
  }

  if (contacts.length > 1000) {
    return res
      .status(400)
      .json({ error: 'Limite de 1.000 contatos por importação para manter estabilidade.' });
  }

  try {
    const ctx = await getAuthContext(req);
    const instanceName = ctx.company.instance_name;

    const { data: defaultSector } = await supabase
      .from('sectors')
      .select('id')
      .eq('company_id', ctx.company.id)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();

    let imported = 0;
    let updated = 0;
    let skipped = 0;

    for (const item of contacts) {
      const rawName = String(item?.name || '').trim();
      const rawPhone = String(item?.phone || '').trim();

      let digits = rawPhone.replace(/\D/g, '');
      if (digits.length === 10 || digits.length === 11) {
        digits = `55${digits}`;
      }

      if (!digits || digits.length < 12) {
        skipped++;
        continue;
      }

      let resolvedPhone = digits;

      if (verifyWhatsapp) {
        try {
          const { data: checkData } = await evoApi.post(`/chat/whatsappNumbers/${instanceName}`, {
            numbers: [digits]
          });
          const found = Array.isArray(checkData) ? checkData[0] : null;
          if (found && found.exists === false) {
            skipped++;
            continue;
          }
          if (found?.jid) {
            resolvedPhone = String(found.jid).split('@')[0].replace(/\D/g, '') || digits;
          }
        } catch {
          // segue com o número formatado caso a verificação falhe
        }
      }

      const displayName = rawName || resolvedPhone;

      let { data: existingLead } = await supabase
        .from('leads')
        .select('*')
        .eq('company_id', ctx.company.id)
        .eq('phone', resolvedPhone)
        .maybeSingle();

      if (existingLead) {
        const updatePayload = {};
        if (rawName && existingLead.name !== rawName) {
          updatePayload.name = rawName;
        }
        if (Object.keys(updatePayload).length > 0) {
          const { data: updatedLead } = await supabase
            .from('leads')
            .update(updatePayload)
            .eq('id', existingLead.id)
            .select()
            .single();
          if (updatedLead) existingLead = updatedLead;
        }
        updated++;
      } else {
        const { data: createdLead, error: insertErr } = await supabase
          .from('leads')
          .insert({
            company_id: ctx.company.id,
            phone: resolvedPhone,
            name: displayName,
            sector_id: defaultSector?.id || null,
            assigned_to: ctx.user.id,
            bot_paused: false,
            custom_fields: rawName ? { nome: rawName } : {},
            flow_state: null
          })
          .select()
          .single();

        if (insertErr || !createdLead) {
          skipped++;
          continue;
        }
        existingLead = createdLead;
        imported++;
      }

      if (tagId && existingLead?.id) {
        await supabase.from('lead_tags').upsert({
          lead_id: existingLead.id,
          tag_id: tagId
        });
      }
    }

    res.json({
      success: true,
      imported,
      updated,
      skipped
    });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.post('/send-manual', async (req, res) => {
  const {
    leadId,
    phone,
    content,
    mediaType = 'text',
    mediaUrl = '',
    fileName = '',
    mimeType = ''
  } = req.body;

  try {
    const ctx = await getAuthContext(req);

    const { data: lead } = leadId
      ? await supabase
          .from('leads')
          .select('*')
          .eq('id', leadId)
          .eq('company_id', ctx.company.id)
          .maybeSingle()
      : { data: null };

    const finalContent = lead ? interpolateVariables(content, lead) : content;

    await sendWhatsAppMessage(
      ctx.company.instance_name,
      phone,
      mediaType,
      finalContent,
      mediaUrl,
      fileName,
      mimeType
    );

    const fallbackLabels = {
      image: '[Imagem enviada]',
      audio: '[Áudio enviado]',
      video: '[Vídeo enviado]',
      document: fileName || 'Documento'
    };

    await saveMessageSafe({
      company_id: ctx.company.id,
      lead_id: leadId,
      sender_type: 'user',
      sender_id: ctx.user.id,
      content: finalContent || fallbackLabels[mediaType] || '',
      media_type: mediaType,
      media_url: mediaUrl || null
    });

    if (leadId) {
      clearLeadFollowUpTimer(leadId);
      await supabase
        .from('leads')
        .update({ bot_paused: true, flow_state: null })
        .eq('id', leadId)
        .eq('company_id', ctx.company.id);
    }

    res.json({ success: true });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// 5. MOTOR DE EXECUÇÃO DE FLUXOS (ISOLADO POR EMPRESA)
async function executeFlow(
  company,
  flowId,
  lead,
  depth = 0,
  isManualBroadcast = false,
  resumeFromNodeId = null,
  resumeFromHandle = null,
  triggerSource = 'auto'
) {
  if (depth > 5 || !company?.id || !company?.instance_name) {
    return { sentCount: 0, executedActions: 0 };
  }

  if (depth === 0 && !resumeFromNodeId) {
    const cooldownKey = `${lead.id}:${flowId}`;
    const lastRun = leadFlowCooldown.get(cooldownKey);
    if (lastRun && Date.now() - lastRun < 8000) {
      return { sentCount: 0, executedActions: 0 };
    }
    leadFlowCooldown.set(cooldownKey, Date.now());
  }

  const { data: flow, error: flowErr } = await supabase
    .from('flows')
    .select('*')
    .eq('id', flowId)
    .eq('company_id', company.id)
    .single();

  if (flowErr || !flow) {
    throw new Error(`Fluxo não encontrado na empresa (${flowErr?.message || flowId}).`);
  }

  if (!isManualBroadcast && !resumeFromNodeId && !flow.is_active) {
    return { sentCount: 0, executedActions: 0 };
  }

  const nodes = Array.isArray(flow.nodes)
    ? flow.nodes
    : typeof flow.nodes === 'string'
    ? JSON.parse(flow.nodes)
    : [];
  const edges = Array.isArray(flow.edges)
    ? flow.edges
    : typeof flow.edges === 'string'
    ? JSON.parse(flow.edges)
    : [];

  let sentCount = 0;
  let executedActions = 0;
  let pausedOnQuestion = false;

  async function runFromNode(currentNode, pathVisited) {
    if (!currentNode || pathVisited.has(currentNode.id)) return;

    const nextVisited = new Set(pathVisited);
    nextVisited.add(currentNode.id);

    const { data: dbLead } = await supabase
      .from('leads')
      .select('*')
      .eq('id', lead.id)
      .eq('company_id', company.id)
      .single();

    const freshLead = dbLead
      ? {
          ...lead,
          ...dbLead,
          custom_fields:
            Object.keys(getLeadCustomFields(dbLead)).length > 0
              ? getLeadCustomFields(dbLead)
              : getLeadCustomFields(lead)
        }
      : lead;

    if (!freshLead) return;
    if (!isManualBroadcast && !resumeFromNodeId && freshLead.bot_paused) return;

    const nodeType = currentNode.data?.type || currentNode.type || '';
    const nodeData = currentNode.data || {};
    let outgoingEdges = edges.filter((e) => e.source === currentNode.id);

    if (nodeType === 'message') {
      const rawText = String(nodeData.text || '').trim();
      if (rawText) {
        const text = interpolateVariables(rawText, freshLead);

        await sendWhatsAppMessage(company.instance_name, freshLead.phone, 'text', text);
        await saveMessageSafe({
          company_id: company.id,
          lead_id: freshLead.id,
          sender_type: 'bot',
          content: text,
          media_type: 'text'
        });
        sentCount++;
        executedActions++;
      }
    } else if (nodeType === 'question') {
      const rawQuestion = String(nodeData.questionText || nodeData.text || '').trim();
      if (rawQuestion) {
        const questionText = interpolateVariables(rawQuestion, freshLead);
        await sendWhatsAppMessage(company.instance_name, freshLead.phone, 'text', questionText);
        await saveMessageSafe({
          company_id: company.id,
          lead_id: freshLead.id,
          sender_type: 'bot',
          content: questionText,
          media_type: 'text'
        });
        sentCount++;
        executedActions++;
      }

      const rawField = nodeData.fieldName;
      const shouldSave = rawField !== '__none__' && rawField !== false && nodeData.noSave !== true;
      const fieldName = shouldSave ? sanitizeFieldName(rawField || 'consumo') : '__none__';

      await supabase
        .from('leads')
        .update({
          flow_state: {
            flowId,
            waitingNodeId: currentNode.id,
            fieldName,
            pausedAt: new Date().toISOString()
          }
        })
        .eq('id', freshLead.id);

      pausedOnQuestion = true;
      await logFlowEvent(
        company.id,
        flowId,
        freshLead.id,
        triggerSource,
        'waiting_reply',
        shouldSave ? `Aguardando resposta para {${fieldName}}` : 'Aguardando resposta do contato'
      );

      clearLeadFollowUpTimer(freshLead.id);
      const hasTimeoutBranch = edges.some(
        (e) => e.source === currentNode.id && e.sourceHandle === 'timeout'
      );
      const timeoutMinutes = Number(nodeData.timeoutMinutes || 0);

      if (hasTimeoutBranch && timeoutMinutes > 0) {
        const timer = setTimeout(async () => {
          pendingFollowUps.delete(freshLead.id);
          try {
            const { data: checkLead } = await supabase
              .from('leads')
              .select('flow_state, bot_paused')
              .eq('id', freshLead.id)
              .maybeSingle();

            if (
              checkLead &&
              !checkLead.bot_paused &&
              checkLead.flow_state?.waitingNodeId === currentNode.id &&
              checkLead.flow_state?.flowId === flowId
            ) {
              await supabase.from('leads').update({ flow_state: null }).eq('id', freshLead.id);
              await logFlowEvent(
                company.id,
                flowId,
                freshLead.id,
                'followup',
                'followup_sent',
                `Follow-up disparado após ${timeoutMinutes} min sem resposta`
              );
              await executeFlow(
                company,
                flowId,
                freshLead,
                depth + 1,
                true,
                currentNode.id,
                'timeout',
                'followup'
              );
            }
          } catch (err) {
            console.error('Erro no follow-up automático:', err.message);
          }
        }, timeoutMinutes * 60 * 1000);

        pendingFollowUps.set(freshLead.id, timer);
      }

      return;
    } else if (nodeType === 'business_hours') {
      const openNow = isWithinBusinessHours(nodeData);
      const expectedHandle = openNow ? 'open' : 'closed';
      outgoingEdges = edges.filter(
        (e) => e.source === currentNode.id && e.sourceHandle === expectedHandle
      );
      executedActions++;
    } else if (nodeType === 'condition') {
      const passed = await evaluateCondition(nodeData, freshLead);
      const expectedHandle = passed ? 'true' : 'false';
      outgoingEdges = edges.filter(
        (e) => e.source === currentNode.id && e.sourceHandle === expectedHandle
      );
      executedActions++;
    } else if (nodeType === 'media') {
      const mediaUrl = nodeData.mediaUrl || nodeData.url || '';
      const mediaType = nodeData.mediaType || 'image';
      const caption = interpolateVariables(String(nodeData.caption || ''), freshLead);
      const customFileName = interpolateVariables(String(nodeData.fileName || ''), freshLead);
      const customMimeType = String(nodeData.mimeType || '');

      if (mediaUrl) {
        await sendWhatsAppMessage(
          company.instance_name,
          freshLead.phone,
          mediaType,
          caption,
          mediaUrl,
          customFileName,
          customMimeType
        );
        const typeLabels = {
          image: '[Imagem enviada]',
          audio: '[Áudio enviado]',
          video: '[Vídeo enviado]',
          document: customFileName || 'Documento'
        };
        await saveMessageSafe({
          company_id: company.id,
          lead_id: freshLead.id,
          sender_type: 'bot',
          content: caption || typeLabels[mediaType] || `[${mediaType}]`,
          media_type: mediaType,
          media_url: mediaUrl
        });
        sentCount++;
        executedActions++;
      }
    } else if (nodeType === 'delay') {
      const seconds = Number(nodeData.seconds ?? 5);
      await sleep(seconds * 1000);
    } else if (nodeType === 'tag' && nodeData.tagId) {
      const { data: templateTag } = await supabase
        .from('tags')
        .select('*')
        .eq('id', nodeData.tagId)
        .eq('company_id', company.id)
        .maybeSingle();

      if (templateTag) {
        const rawTagName = String(templateTag.name || '').trim();
        const resolvedTagName = interpolateVariables(rawTagName, freshLead).trim();

        if (
          resolvedTagName &&
          resolvedTagName !== rawTagName &&
          !/\{[a-zA-Z0-9_]+\}/.test(resolvedTagName)
        ) {
          let { data: existingTag } = await supabase
            .from('tags')
            .select('id')
            .eq('company_id', company.id)
            .ilike('name', resolvedTagName)
            .maybeSingle();

          let targetTagId = existingTag?.id;

          if (!targetTagId) {
            const { data: createdTag } = await supabase
              .from('tags')
              .insert({
                company_id: company.id,
                name: resolvedTagName,
                color: templateTag.color || '#10b981'
              })
              .select('id')
              .single();
            targetTagId = createdTag?.id;
          }

          if (targetTagId) {
            await supabase.from('lead_tags').upsert({
              lead_id: freshLead.id,
              tag_id: targetTagId
            });
            executedActions++;
          }
        } else if (!/\{[a-zA-Z0-9_]+\}/.test(rawTagName)) {
          await supabase.from('lead_tags').upsert({
            lead_id: freshLead.id,
            tag_id: templateTag.id
          });
          executedActions++;
        }
      }
    } else if (nodeType === 'assign') {
      await supabase
        .from('leads')
        .update({
          assigned_to: nodeData.userId || null,
          sector_id: nodeData.sectorId || freshLead.sector_id
        })
        .eq('id', freshLead.id)
        .eq('company_id', company.id);
      executedActions++;
    } else if (nodeType === 'weighted_split') {
      const branches = nodeData.branches || [];
      const roll = Math.random() * 100;
      let cumulative = 0;
      let chosenBranchId = branches[0]?.id;

      for (const b of branches) {
        cumulative += Number(b.weight);
        if (roll <= cumulative) {
          chosenBranchId = b.id;
          break;
        }
      }
      outgoingEdges = edges.filter(
        (e) => e.source === currentNode.id && e.sourceHandle === chosenBranchId
      );
    } else if (nodeType === 'subflow' && nodeData.targetFlowId) {
      const subRes = await executeFlow(
        company,
        nodeData.targetFlowId,
        freshLead,
        depth + 1,
        isManualBroadcast,
        null,
        null,
        'subflow'
      );
      sentCount += subRes?.sentCount || 0;
      executedActions += subRes?.executedActions || 0;
    }

    for (const edge of outgoingEdges) {
      const nextNode = nodes.find((n) => n.id === edge.target);
      if (nextNode) {
        await runFromNode(nextNode, nextVisited);
      }
    }
  }

  if (resumeFromNodeId) {
    const waitingNode = nodes.find((n) => n.id === resumeFromNodeId);
    if (!waitingNode) return { sentCount: 0, executedActions: 0 };

    const nextEdges = edges.filter((e) => {
      if (e.source !== waitingNode.id) return false;
      if (resumeFromHandle === 'timeout') return e.sourceHandle === 'timeout';
      return !e.sourceHandle || e.sourceHandle === 'default';
    });

    for (const edge of nextEdges) {
      const nextNode = nodes.find((n) => n.id === edge.target);
      if (nextNode) {
        await runFromNode(nextNode, new Set([waitingNode.id]));
      }
    }

    if (!pausedOnQuestion) {
      await logFlowEvent(
        company.id,
        flowId,
        lead.id,
        triggerSource,
        'completed',
        `Fluxo concluído (${sentCount} envio(s))`
      );
    }
    return { sentCount, executedActions };
  }

  const startNode = nodes.find(
    (n) =>
      n.type === 'start' ||
      n.type === 'trigger' ||
      String(n.data?.label || '').trim().toUpperCase() === 'INICIO' ||
      String(n.data?.label || '').trim().toUpperCase() === 'INÍCIO'
  );

  if (!startNode) {
    return { sentCount: 0, executedActions: 0, reason: 'missing_start' };
  }

  const startEdges = edges.filter((e) => e.source === startNode.id);
  if (startEdges.length === 0) {
    return { sentCount: 0, executedActions: 0, reason: 'disconnected_start' };
  }

  await supabase.from('leads').update({ flow_state: null }).eq('id', lead.id);
  await logFlowEvent(company.id, flowId, lead.id, triggerSource, 'started', `Fluxo "${flow.name}" iniciado`);

  await runFromNode(startNode, new Set());

  if (!pausedOnQuestion && executedActions > 0) {
    await logFlowEvent(
      company.id,
      flowId,
      lead.id,
      triggerSource,
      'completed',
      `Fluxo "${flow.name}" finalizado (${sentCount} envio(s))`
    );
  }

  return { sentCount, executedActions };
}

app.post('/send-flow-to-lead', async (req, res) => {
  const { flowId, leadId } = req.body;
  if (!flowId || !leadId) {
    return res.status(400).json({ error: 'Selecione um fluxo e um contato válidos.' });
  }

  try {
    const ctx = await getAuthContext(req);

    const { data: lead, error: leadErr } = await supabase
      .from('leads')
      .select('*')
      .eq('id', leadId)
      .eq('company_id', ctx.company.id)
      .single();

    if (leadErr || !lead) {
      return res.status(404).json({ error: 'Contato não encontrado nesta empresa.' });
    }

    clearLeadFollowUpTimer(lead.id);
    await supabase
      .from('leads')
      .update({ bot_paused: false, flow_state: null })
      .eq('id', lead.id);

    const result = await executeFlow(
      ctx.company,
      flowId,
      { ...lead, bot_paused: false, flow_state: null },
      0,
      true,
      null,
      null,
      'chat_manual'
    );

    if (String(lead.phone || '').endsWith('@g.us')) {
      await supabase.from('leads').update({ bot_paused: true, flow_state: null }).eq('id', lead.id);
    }

    if (result?.reason === 'missing_start') {
      return res.status(400).json({
        error: 'Este fluxo está sem o bloco INÍCIO. Edite o fluxo, adicione o bloco INÍCIO e salve.'
      });
    }

    if (result?.reason === 'disconnected_start') {
      return res.status(400).json({
        error: 'O bloco INÍCIO não está ligado a nenhum bloco. Edite o fluxo e ligue a saída do INÍCIO.'
      });
    }

    if (!result || result.executedActions === 0) {
      return res.status(400).json({
        error: 'Nenhuma ação executada. Verifique se os blocos do fluxo possuem texto ou mídia.'
      });
    }

    res.json({ success: true, sentCount: result.sentCount });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.post('/broadcast-flow', async (req, res) => {
  const { flowId, targetType, tagId, groupId, delaySeconds = 5 } = req.body;

  if (!flowId) {
    return res.status(400).json({ error: 'Selecione um fluxo para disparar.' });
  }

  try {
    const ctx = await getAuthContext(req);
    if (!ctx.permissions.send_broadcast && !ctx.isOwner) {
      return res.status(403).json({ error: 'Seu cargo não tem permissão para disparos em massa.' });
    }

    let targetLeads = [];

    if (targetType === 'all') {
      const { data } = await supabase
        .from('leads')
        .select('*')
        .eq('company_id', ctx.company.id);
      targetLeads = (data || []).filter((l) => !String(l.phone || '').endsWith('@g.us'));
    } else if (targetType === 'tag' && tagId) {
      const { data: relations } = await supabase
        .from('lead_tags')
        .select('lead_id')
        .eq('tag_id', tagId);

      const ids = (relations || []).map((r) => r.lead_id);
      if (ids.length > 0) {
        const { data } = await supabase
          .from('leads')
          .select('*')
          .eq('company_id', ctx.company.id)
          .in('id', ids);
        targetLeads = data || [];
      }
    } else if (targetType === 'group' && groupId) {
      const { data: members } = await supabase
        .from('contact_group_members')
        .select('lead_id')
        .eq('group_id', groupId);

      const ids = (members || []).map((m) => m.lead_id);
      if (ids.length > 0) {
        const { data } = await supabase
          .from('leads')
          .select('*')
          .eq('company_id', ctx.company.id)
          .in('id', ids);
        targetLeads = data || [];
      }
    }

    const uniqueLeads = Array.from(new Map(targetLeads.map((l) => [l.id, l])).values());

    if (uniqueLeads.length === 0) {
      return res.status(400).json({ error: 'Nenhum cliente encontrado para o público selecionado.' });
    }

    const firstResult = await executeFlow(
      ctx.company,
      flowId,
      uniqueLeads[0],
      0,
      true,
      null,
      null,
      'broadcast'
    );

    if (firstResult?.reason === 'missing_start') {
      return res.status(400).json({
        error: 'Este fluxo está sem o bloco INÍCIO. Abra a aba Fluxos, adicione o bloco INÍCIO e salve.'
      });
    }

    if (firstResult?.reason === 'disconnected_start') {
      return res.status(400).json({
        error: 'O bloco INÍCIO não está ligado a nenhum bloco. Ligue a saída do INÍCIO e salve o fluxo.'
      });
    }

    if (!firstResult || firstResult.executedActions === 0) {
      return res.status(400).json({
        error: 'Nenhuma ação foi executada. Verifique se o bloco ligado ao INÍCIO possui texto ou arquivo.'
      });
    }

    res.json({ success: true, total: uniqueLeads.length });

    if (uniqueLeads.length > 1) {
      (async () => {
        for (let i = 1; i < uniqueLeads.length; i++) {
          if (Number(delaySeconds) > 0) {
            await sleep(Number(delaySeconds) * 1000);
          }
          const lead = uniqueLeads[i];
          try {
            await executeFlow(ctx.company, flowId, lead, 0, true, null, null, 'broadcast');
          } catch (err) {
            console.error(`Erro ao enviar fluxo para ${lead.phone}:`, err.message);
          }
        }
      })();
    }
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// 7. RECEBER MENSAGENS NO WEBHOOK (ROTEAMENTO MULTIEMPRESAS POR INSTÂNCIA)
async function handleEvolutionWebhook(req, res) {
  res.sendStatus(200);
  const event = req.body;
  const eventName = (event.event || '').toLowerCase();
  const rawInstance = req.params.instanceName || event.instance || process.env.INSTANCE_NAME || '';

  const company = await resolveCompanyByInstance(rawInstance);
  if (!company) return;
  const instanceName = company.instance_name;

  if (eventName === 'connection.update' || eventName === 'connection_update') {
    const state = event.data?.state;
    if (state === 'open') {
      connectedInstances.add(instanceName);
      await refreshOwnerPhone(instanceName);
      syncUnmutedGroups(company, false).catch(() => null);
      console.log(`WhatsApp conectado (${company.name} / ${instanceName})`);
    } else if (state === 'close') {
      if (event.data?.statusReason === 401) {
        connectedInstances.delete(instanceName);
        ownerPhoneByInstance.delete(instanceName);
        await clearCompanyChatsData(company);
        await evoApi.delete(`/instance/delete/${instanceName}`).catch(() => null);
      }
    }
    return;
  }

  if (
    eventName === 'chats.upsert' ||
    eventName === 'chats_upsert' ||
    eventName === 'chats.update' ||
    eventName === 'chats_update'
  ) {
    const chatList = Array.isArray(event.data) ? event.data : event.data ? [event.data] : [];
    for (const chat of chatList) {
      const jid = String(chat?.remoteJid || chat?.id || chat?.jid || '');
      if (!jid.endsWith('@g.us')) continue;
      const cacheKey = `${instanceName}:${jid}`;

      if (
        chat.muteEndTime !== undefined ||
        chat.mute !== undefined ||
        chat.muteExpiration !== undefined ||
        chat.isMuted !== undefined ||
        chat.muted !== undefined
      ) {
        mutedGroupsCache.set(cacheKey, { isMuted: isChatMuted(chat), checkedAt: Date.now() });
      }

      const chatName = String(chat.name || chat.subject || '').trim();
      if (chatName && !chatName.endsWith('@g.us')) {
        groupNamesCache.set(cacheKey, chatName);
      }
    }
    return;
  }

  if (eventName !== 'messages.upsert' && eventName !== 'messages_upsert') return;

  const msgData = event.data;
  if (!msgData) return;

  const msgId = msgData.key?.id;
  if (msgId) {
    const dedupKey = `${instanceName}:${msgId}`;
    if (processedMessageIds.has(dedupKey)) return;
    markMessageAsProcessed(dedupKey);
  }

  const rawJid = msgData.key?.remoteJid || '';
  if (!rawJid || rawJid === 'status@broadcast' || rawJid.endsWith('@newsletter')) return;

  const isGroup = rawJid.endsWith('@g.us');
  const isUnresolvedLid = !isGroup && rawJid.endsWith('@lid') && !msgData.key?.remoteJidAlt;
  const targetJid =
    !isGroup && rawJid.endsWith('@lid') && msgData.key?.remoteJidAlt
      ? msgData.key.remoteJidAlt
      : rawJid;

  const phone = isGroup || isUnresolvedLid
    ? targetJid
    : targetJid.split('@')[0].replace(/\D/g, '');
  if (!phone || phone === '13135550002') return;

  const parsed = parseMessagePayload(msgData.message);
  if (!parsed) return;

  if (isBotEcho(instanceName, phone, parsed.text)) {
    return;
  }

  const ownerPhone = ownerPhoneByInstance.get(instanceName) || '';
  const isSelfNumber = !isGroup && Boolean(ownerPhone && phone === ownerPhone);
  const isFromMe = Boolean(msgData.key?.fromMe) || isSelfNumber;

  let conversationName = !isFromMe && msgData.pushName ? msgData.pushName : phone;
  let storedContent = parsed.text;

  if (isGroup) {
    const groupInfo = await getGroupInfoAndMuteStatus(instanceName, phone);
    if (groupInfo.isMuted) {
      return;
    }

    conversationName = groupInfo.subject;

    if (!isFromMe) {
      const participantRaw = msgData.key?.participant || msgData.participant || '';
      const participantPhone = participantRaw.split('@')[0].replace(/\D/g, '');
      const senderLabel = String(msgData.pushName || participantPhone || 'Participante').trim();
      storedContent = `[${senderLabel}]: ${parsed.text}`;
    }
  }

  let { data: lead } = await supabase
    .from('leads')
    .select('*')
    .eq('company_id', company.id)
    .eq('phone', phone)
    .maybeSingle();

  const isFirstContact = !lead;

  if (!lead) {
    const { data: defaultSector } = await supabase
      .from('sectors')
      .select('id')
      .eq('company_id', company.id)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();

    const { data: newLead, error: insertError } = await supabase
      .from('leads')
      .insert({
        company_id: company.id,
        phone,
        name: conversationName,
        sector_id: defaultSector?.id || null,
        bot_paused: isGroup ? true : false,
        custom_fields: isGroup ? { is_group: true } : {},
        flow_state: null
      })
      .select()
      .single();

    if (insertError) {
      console.error('Erro ao salvar lead no Supabase:', insertError.message);
      return;
    }
    lead = newLead;
  } else if (isGroup) {
    if (
      conversationName &&
      conversationName !== 'Grupo WhatsApp' &&
      (lead.name === phone || lead.name === 'Grupo WhatsApp')
    ) {
      await supabase.from('leads').update({ name: conversationName }).eq('id', lead.id);
    }
  } else if (!isFromMe && msgData.pushName && !getLeadCustomFields(lead).nome) {
    await supabase.from('leads').update({ name: conversationName }).eq('id', lead.id);
  }

  await saveMessageSafe({
    company_id: company.id,
    lead_id: lead.id,
    sender_type: isFromMe ? 'user' : 'lead',
    content: storedContent,
    media_type: parsed.type,
    media_url: parsed.type !== 'text' && msgData.key ? JSON.stringify(msgData.key) : null
  });

  if (isGroup) return;

  if (isFromMe) {
    clearLeadFollowUpTimer(lead.id);
    if (!lead.bot_paused || lead.flow_state) {
      await supabase
        .from('leads')
        .update({ bot_paused: true, flow_state: null })
        .eq('id', lead.id);
    }
    return;
  }

  clearLeadFollowUpTimer(lead.id);
  if (lead.bot_paused) return;

  if (lead.flow_state && lead.flow_state.flowId && lead.flow_state.waitingNodeId) {
    const state = lead.flow_state;
    const answerValue = String(parsed.text || '').trim();
    const currentCustom = getLeadCustomFields(lead);

    const leadUpdate = { flow_state: null };

    if (state.fieldName && state.fieldName !== '__none__') {
      leadUpdate.custom_fields = {
        ...currentCustom,
        ultima_resposta: answerValue,
        [state.fieldName]: answerValue
      };

      if (state.fieldName === 'nome' && answerValue.length >= 2) {
        leadUpdate.name = answerValue;
      }
    }

    const { data: updatedLead, error: updateErr } = await supabase
      .from('leads')
      .update(leadUpdate)
      .eq('id', lead.id)
      .select()
      .single();

    if (updateErr) {
      await supabase.from('leads').update({ flow_state: null }).eq('id', lead.id);
    }

    const leadForResume = updatedLead || { ...lead, ...leadUpdate };

    executeFlow(
      company,
      state.flowId,
      leadForResume,
      0,
      true,
      state.waitingNodeId,
      'default',
      'reply'
    ).catch((err) => console.error('Erro ao retomar fluxo após resposta:', err.message));
    return;
  }

  const { data: flows } = await supabase
    .from('flows')
    .select('*')
    .eq('company_id', company.id)
    .eq('is_active', true)
    .eq('is_subflow', false);

  const activeFlows = flows || [];

  const keywordFlow = activeFlows.find((f) => {
    const isKeywordTrigger =
      f.trigger_type === 'keyword' ||
      (typeof f.trigger_keyword === 'string' && f.trigger_keyword.startsWith('auto:'));

    if (!isKeywordTrigger) return false;

    const rawKw =
      typeof f.trigger_keyword === 'string' && f.trigger_keyword.startsWith('auto:')
        ? f.trigger_keyword.slice(5)
        : f.trigger_keyword || '';

    const mode = f.match_mode || 'contains';
    return matchesKeywordRule(parsed.text, rawKw, mode);
  });

  if (keywordFlow) {
    executeFlow(company, keywordFlow.id, lead, 0, false, null, null, 'keyword').catch((err) =>
      console.error('Erro na automação por palavra-chave:', err.message)
    );
    return;
  }

  if (isFirstContact) {
    const welcomeFlow = activeFlows.find((f) => f.trigger_type === 'welcome');
    if (welcomeFlow) {
      executeFlow(company, welcomeFlow.id, lead, 0, false, null, null, 'welcome').catch((err) =>
        console.error('Erro na automação de boas-vindas:', err.message)
      );
    }
  }
}

app.post('/webhook', handleEvolutionWebhook);
app.post('/webhook/:instanceName', handleEvolutionWebhook);

const PORT = process.env.PORT || 4000;
app.listen(PORT, async () => {
  console.log(`RelayFlow — Motor de Automação Multiempresas rodando na porta ${PORT}`);
  await ensureMediaBucket();

  const { data: allCompanies } = await supabase.from('companies').select('*');
  for (const company of allCompanies || []) {
    const stateRes = await evoApi
      .get(`/instance/connectionState/${company.instance_name}`)
      .catch(() => null);
    if (stateRes?.data?.instance?.state === 'open') {
      connectedInstances.add(company.instance_name);
      await ensureWebhook(company.instance_name);
      syncUnmutedGroups(company, false).catch(() => null);
    }
  }
});