'use server'

import { prisma } from '@/lib/prisma'
import { Role } from '@prisma/client'
import { revalidatePath } from 'next/cache'
import { authErrorMessage, requireOrgMember, requireUser } from '@/lib/auth'

export interface RegisterCompanyDTO {
  userId?: string // Ignorado: usa o usuário logado
  companyName: string
  cnpj?: string
  faturamentoAnual?: string
  gastoComprasAno?: string
  categoriasPraticadas?: string[]
  escopoMercado?: string
  moedasUtilizadas?: string[]
  segmentoEmpresa?: string
}

// 1. Obter o estado de cadastro unificado do usuário e empresa
export async function getUserProfileState(_userId?: string) {
  try {
    const { id: userId } = await requireUser()
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        organizations: {
          include: { organization: true },
        },
      },
    })

    if (!user) return { success: false, hasCompany: false, isCloser: false }

    const hasCompany = user.organizations.length > 0
    const isCloser = user.role === Role.CONSULTANT || user.role === Role.ADMIN

    return {
      success: true,
      user,
      hasCompany,
      isCloser,
      company: hasCompany ? user.organizations[0].organization : null,
      organization: hasCompany ? user.organizations[0].organization : null,
    }
  } catch (error) {
    console.error('Erro ao buscar perfil:', error)
    return { success: false, hasCompany: false, isCloser: false }
  }
}

// 2. Onboarding On-Demand: Cadastrar Empresa Enriquecida
export async function registerCompanyOnDemand(input: RegisterCompanyDTO) {
  try {
    const sessionUser = await requireUser()
    const data = { ...input, userId: sessionUser.id, companyName: (input.companyName || 'Minha Empresa').trim().slice(0, 120) }

    // Usuário que já tem empresa não cria outra: devolve a existente.
    const existingLink = await prisma.usersOnOrganizations.findFirst({
      where: { userId: data.userId },
      include: { organization: true },
    })
    if (existingLink) return { success: true, organization: existingLink.organization }

    const slug = `org-${data.companyName.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${data.userId.slice(0, 4)}-${Date.now().toString(36)}`

    // Cria a organização no Prisma com a qualificação B2B
    const org = await prisma.organization.create({
      data: {
        name: data.companyName,
        slug,
        cnpj: data.cnpj || null,
        faturamentoAnual: data.faturamentoAnual || null,
        gastoComprasAno: data.gastoComprasAno || null,
        categoriasPraticadas: data.categoriasPraticadas ? data.categoriasPraticadas.join(', ') : null,
        escopoMercado: data.escopoMercado || 'NACIONAL',
        moedasUtilizadas: data.moedasUtilizadas ? data.moedasUtilizadas.join(', ') : 'BRL',
        segmentoEmpresa: data.segmentoEmpresa || 'COMERCIO',
      },
    })

    // Garante que o usuário exista
    const user = await prisma.user.upsert({
      where: { id: data.userId },
      update: {},
      create: {
        id: data.userId,
        email: `user-${data.userId.slice(0, 8)}@deuacordo.com`,
        name: data.companyName,
        role: Role.BUYER,
      },
    })

    // Vincula Usuário à Organização
    await prisma.usersOnOrganizations.create({
      data: {
        userId: user.id,
        organizationId: org.id,
        role: Role.BUYER,
      },
    })

    revalidatePath('/dashboard')
    revalidatePath('/dashboard/empresa')
    revalidatePath('/dashboard/empresa/configuracoes')
    revalidatePath('/dashboard/closer')
    return { success: true, organization: org }
  } catch (error: unknown) {
    console.error('Erro ao registrar empresa:', error)
    return {
      success: false,
      error: authErrorMessage(error, 'Falha ao cadastrar empresa.'),
    }
  }
}

// 3. Onboarding On-Demand: Ativar Perfil de Closer/Consultor
export async function activateCloserProfileOnDemand(_userId?: string) {
  try {
    const sessionUser = await requireUser()
    // Administradores mantêm o papel; os demais viram negociadores (onboarding sob demanda).
    if (sessionUser.role === Role.ADMIN || sessionUser.role === Role.CONSULTANT) {
      const current = await prisma.user.findUnique({ where: { id: sessionUser.id } })
      return { success: true, user: current }
    }
    const updatedUser = await prisma.user.update({
      where: { id: sessionUser.id },
      data: { role: Role.CONSULTANT },
    })

    revalidatePath('/dashboard')
    revalidatePath('/dashboard/closer')
    return { success: true, user: updatedUser }
  } catch (error) {
    console.error('Erro ao ativar perfil de closer:', error)
    return { success: false, error: authErrorMessage(error, 'Falha ao ativar perfil de closer.') }
  }
}

// 4. Buscar dados da Empresa para a página de Configurações
export async function getCompanyData(_userId?: string) {
  try {
    const { id: userId } = await requireUser()
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        organizations: {
          include: { organization: true },
        },
      },
    })

    if (!user || user.organizations.length === 0) {
      return { success: false, error: 'Empresa não encontrada.' }
    }

    return {
      success: true,
      organization: user.organizations[0].organization,
    }
  } catch (error) {
    console.error('Erro ao buscar dados da empresa:', error)
    return { success: false, error: authErrorMessage(error, 'Erro ao carregar configurações da empresa.') }
  }
}

// 5. Atualizar dados da Empresa
export async function updateCompanyData(data: {
  organizationId: string
  companyName: string
  cnpj?: string
  faturamentoAnual?: string
  gastoComprasAno?: string
  categoriasPraticadas?: string[]
  escopoMercado?: string
  moedasUtilizadas?: string[]
  segmentoEmpresa?: string
}) {
  try {
    await requireOrgMember(data.organizationId)
    const updatedOrg = await prisma.organization.update({
      where: { id: data.organizationId },
      data: {
        name: data.companyName,
        cnpj: data.cnpj || null,
        faturamentoAnual: data.faturamentoAnual || null,
        gastoComprasAno: data.gastoComprasAno || null,
        categoriasPraticadas: data.categoriasPraticadas ? data.categoriasPraticadas.join(', ') : null,
        escopoMercado: data.escopoMercado || 'NACIONAL',
        moedasUtilizadas: data.moedasUtilizadas ? data.moedasUtilizadas.join(', ') : 'BRL',
        segmentoEmpresa: data.segmentoEmpresa || 'COMERCIO',
      },
    })

    revalidatePath('/dashboard')
    revalidatePath('/dashboard/empresa')
    revalidatePath('/dashboard/empresa/configuracoes')
    revalidatePath('/dashboard/closer')

    return { success: true, organization: updatedOrg }
  } catch (error: unknown) {
    console.error('Erro ao atualizar empresa:', error)
    return {
      success: false,
      error: authErrorMessage(error, 'Erro ao atualizar configurações da empresa.'),
    }
  }
}