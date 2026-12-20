'use client'

import { useState, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import type { User } from '@supabase/supabase-js'
import {
  getBreakdownsByOrganization,
  saveCostBreakdown,
  deleteCostBreakdown,
  getCostSettings,
  saveCostSettings,
  BreakdownBlockItem,
  SubItem,
} from '@/app/actions/breakdown'
import { createDealFromBreakdown } from '@/app/actions/deals'
import { getUserProfileState } from '@/app/actions/user'
import { suggestTargetPrice, totalCurrent, totalTarget, blockCurrent } from '@/lib/breakdown-calc'
import AppShell, { Spinner as PageSpinner } from '@/app/components/AppShell'

// ── DESIGN SYSTEM B2B DEUACORDO (TOKENS EXECUTIVOS) ──
const TOKENS = {
  bgApp: '#F8FAFC',
  bgSidebar: '#FFFFFF',
  bgCard: '#FFFFFF',
  bgCardElevated: '#F1F5F9',
  primary: '#047857',
  primaryHover: '#065F46',
  primaryLight: 'rgba(4, 120, 87, 0.08)',
  textMain: '#0F172A',
  textMuted: '#64748B',
  border: '#E2E8F0',
  borderLight: '#CBD5E1',
  danger: '#DC2626',
  dangerLight: 'rgba(220, 38, 38, 0.08)',
}

const UNIDADES_MEDIDA = [
  { label: 'kg', code: 'kg' },
  { label: 'g', code: 'g' },
  { label: 'un', code: 'un' },
  { label: 'L', code: 'L' },
  { label: 'ml', code: 'ml' },
  { label: 'm', code: 'm' },
  { label: 'h', code: 'h' },
  { label: 'cx', code: 'cx' },
]

const brl = (n: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(isNaN(n) ? 0 : n)

const pct = (n: number) =>
  new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 2 }).format(isNaN(n) ? 0 : n) + '%'

const BLOCOS_SUGERIDOS = [
  'Matéria-Prima / Insumos',
  'Mão de Obra Direta & Encargos',
  'Energia / Utilidades Industriais',
  'Frete / Logística / Armazenagem',
  'Embalagens & Rótulos',
  'Impostos Faturados (PIS/COFINS/ICMS)',
  'Serviços Terceirizados / Usinagem'
]

interface FixedCost { id: string; name: string; value: number }
interface RawMaterial { id: string; name: string; price: number; unit: string }
interface DetailedSubItem extends SubItem { scrapRate?: number; notes?: string }

export default function AiBreakdownPage() {
  const router = useRouter()
  const [user, setUser]               = useState<User | null>(null)
  const [orgId, setOrgId]             = useState<string | null>(null)
  const [breakdowns, setBreakdowns]   = useState<any[]>([])
  const [carregando, setCarregando]   = useState(true)
  const [salvando, setSalvando]       = useState(false)
  const [selectedId, setSelectedId]   = useState<string | null>(null)

  // 1. Custos Fixos Globais
  const [fixedCosts, setFixedCosts] = useState<FixedCost[]>([])
  const [newFcName, setNewFcName]   = useState('')
  const [newFcValue, setNewFcValue] = useState('')
  
  // Edição inline de custo fixo
  const [editingFcId, setEditingFcId]       = useState<string | null>(null)
  const [editingFcName, setEditingFcName]   = useState('')
  const [editingFcValue, setEditingFcValue] = useState('')

  // 2. Banco de Insumos / Matérias-Primas
  const [rawMaterials, setRawMaterials] = useState<RawMaterial[]>([])
  const [newRmName, setNewRmName]       = useState('')
  const [newRmPrice, setNewRmPrice]     = useState('')
  const [newRmUnit, setNewRmUnit]       = useState('kg')

  // Edição inline de Insumo
  const [editingRmId, setEditingRmId]       = useState<string | null>(null)
  const [editingRmName, setEditingRmName]   = useState('')
  const [editingRmPrice, setEditingRmPrice] = useState('')
  const [editingRmUnit, setEditingRmUnit]   = useState('kg')

  // 3. Ficha de Produto & Tributação (Edição Ativa)
  const [productName, setProductName]         = useState('')
  const [sellingPrice, setSellingPrice]       = useState('')
  const [projectedVolume, setProjectedVolume] = useState('100')
  const [markupPercent, setMarkupPercent]     = useState('')
  const [taxRateOnSales, setTaxRateOnSales]   = useState('0')

  // Estado do Form de Subitens
  const [selectedRmId, setSelectedRmId]         = useState<string>('')
  const [subName, setSubName]                     = useState('')
  const [subQty, setSubQty]                       = useState('1')
  const [subUnit, setSubUnit]                     = useState('g')
  const [subScrapRate, setSubScrapRate]           = useState('0')
  const [calculatedSubCost, setCalculatedSubCost] = useState<number>(0)

  const [editingBlockId, setEditingBlockId]     = useState<string | null>(null)
  const [editingBlockName, setEditingBlockName] = useState('')

  // Blocos de Custo
  const [blocks, setBlocks] = useState<BreakdownBlockItem[]>([
    { id: '1', name: 'Matéria-Prima / Insumos', currentCost: 0, targetCost: 0, subItems: [] },
    { id: '2', name: 'Mão de Obra Direta & Encargos', currentCost: 0, targetCost: 0, subItems: [] },
  ])

  const [customCategory, setCustomCategory] = useState('')
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null)
  const [salvandoAjustes, setSalvandoAjustes] = useState(false)
  const [mesaModal, setMesaModal] = useState(false)
  const [mesaBaseId, setMesaBaseId] = useState<string | null>(null)
  const [mesaQtd, setMesaQtd] = useState('')
  const [mesaPrazo, setMesaPrazo] = useState('15')
  const [mesaAlvo, setMesaAlvo] = useState('')
  const [mesaRascunho, setMesaRascunho] = useState(false)
  const [criandoMesa, setCriandoMesa] = useState(false)

  const initData = useCallback(async (uid: string) => {
    try {
      setCarregando(true)
      const profile = await getUserProfileState(uid)
      let targetOrgId = profile.success && profile.company ? profile.company.id : null
      if (!targetOrgId) targetOrgId = uid
      setOrgId(targetOrgId)

      // Custos fixos e insumos moram no banco, compartilhados por todos os dispositivos.
      // Quem já tinha dados só neste navegador tem o conteúdo importado uma única vez.
      const settings = await getCostSettings(targetOrgId)
      if (settings.success && settings.exists) {
        setFixedCosts(settings.fixedCosts)
        setRawMaterials(settings.rawMaterials)
      } else {
        let fc: FixedCost[] = []
        let rm: RawMaterial[] = []
        try {
          const lf = localStorage.getItem(`deuacordo_fc_${targetOrgId}`)
          const lr = localStorage.getItem(`deuacordo_rm_${targetOrgId}`)
          if (lf) fc = JSON.parse(lf)
          if (lr) rm = JSON.parse(lr)
        } catch { /* armazenamento indisponível */ }
        setFixedCosts(fc)
        setRawMaterials(rm)
        if (fc.length || rm.length) {
          const saved = await saveCostSettings({ fixedCosts: fc, rawMaterials: rm })
          if (saved.success) setAviso({ tipo: 'ok', texto: 'Importamos os custos fixos e insumos deste navegador para a sua conta.' })
        }
      }

      const res = await getBreakdownsByOrganization(targetOrgId)
      if (res.success && res.data) {
        setBreakdowns(res.data)
      }
    } catch (err) {
      console.error('Erro ao carregar dados:', err)
    } finally {
      setCarregando(false)
    }
  }, [])

  useEffect(() => {
    async function checkUser() {
      const { data: { user: u } } = await supabase.auth.getUser()
      if (!u) { router.replace('/login'); return }
      setUser(u)
      await initData(u.id)
    }
    checkUser()
  }, [router, initData])

  useEffect(() => {
    const rm = rawMaterials.find(m => m.id === selectedRmId)
    const qty = parseFloat(subQty) || 0
    const scrapPct = parseFloat(subScrapRate) || 0
    let baseCost = 0

    if (rm) {
      setSubName(rm.name)
      if (rm.unit === 'kg' && subUnit === 'g') baseCost = (rm.price / 1000) * qty
      else if (rm.unit === 'L' && subUnit === 'ml') baseCost = (rm.price / 1000) * qty
      else baseCost = rm.price * qty
    } else if (subName && !selectedRmId) {
      const unitPrice = parseFloat(subUnit) || 0
      baseCost = qty * unitPrice
    }

    setCalculatedSubCost(baseCost * (1 + scrapPct / 100))
  }, [selectedRmId, subQty, subUnit, subScrapRate, rawMaterials, subName])

  function getSavedVolume(b: any): number {
    const v = Number(b?.projectedVolume)
    return Number.isFinite(v) && v > 0 ? v : 100
  }

  function loadBreakdownIntoForm(b: any) {
    setSelectedId(b.id)
    setProductName(b.productName || b.product_name || '')
    setSellingPrice(b.sellingPrice !== undefined && b.sellingPrice !== null ? String(b.sellingPrice) : '')
    
    const vol = getSavedVolume(b)
    setProjectedVolume(String(vol))
    
    setMarkupPercent(b.currentMarkup ? b.currentMarkup.toFixed(1) : '')
    setTaxRateOnSales(String(b.taxRatePct ?? 0))
    if (Array.isArray(b.blocks)) setBlocks(b.blocks)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function resetForm() {
    setSelectedId(null)
    setProductName('')
    setSellingPrice('')
    setProjectedVolume('100')
    setMarkupPercent('')
    setTaxRateOnSales('0')
    setBlocks([
      { id: Date.now().toString() + '1', name: 'Matéria-Prima / Insumos', currentCost: 0, targetCost: 0, subItems: [] },
      { id: Date.now().toString() + '2', name: 'Mão de Obra Direta & Encargos', currentCost: 0, targetCost: 0, subItems: [] },
    ])
  }

  async function gravarAjustes(fc: FixedCost[], rm: RawMaterial[]) {
    setSalvandoAjustes(true)
    const r = await saveCostSettings({ fixedCosts: fc, rawMaterials: rm })
    setSalvandoAjustes(false)
    if (!r.success) setAviso({ tipo: 'erro', texto: r.error || 'Não foi possível salvar. Tente de novo.' })
  }
  const persistFC = (data: FixedCost[]) => { setFixedCosts(data); void gravarAjustes(data, rawMaterials) }
  const persistRM = (data: RawMaterial[]) => { setRawMaterials(data); void gravarAjustes(fixedCosts, data) }

  // Gestão de Custos Fixos
  function handleAddFixedCost() {
    if (!newFcName.trim() || !newFcValue) return
    persistFC([...fixedCosts, { id: Date.now().toString(), name: newFcName.trim(), value: parseFloat(newFcValue) || 0 }])
    setNewFcName(''); setNewFcValue('')
  }

  function handleStartEditFc(fc: FixedCost) {
    setEditingFcId(fc.id)
    setEditingFcName(fc.name)
    setEditingFcValue(String(fc.value))
  }

  function handleSaveEditFc() {
    if (!editingFcId || !editingFcName.trim()) return
    const updated = fixedCosts.map(fc => 
      fc.id === editingFcId ? { ...fc, name: editingFcName.trim(), value: parseFloat(editingFcValue) || 0 } : fc
    )
    persistFC(updated)
    setEditingFcId(null); setEditingFcName(''); setEditingFcValue('')
  }

  function handleRemoveFixedCost(id: string) { persistFC(fixedCosts.filter(fc => fc.id !== id)) }

  // Gestão de Banco de Insumos
  function handleAddRawMaterial() {
    if (!newRmName.trim() || !newRmPrice) return
    persistRM([...rawMaterials, { id: Date.now().toString(), name: newRmName.trim(), price: parseFloat(newRmPrice) || 0, unit: newRmUnit }])
    setNewRmName(''); setNewRmPrice('')
  }

  function handleStartEditRm(rm: RawMaterial) {
    setEditingRmId(rm.id)
    setEditingRmName(rm.name)
    setEditingRmPrice(String(rm.price))
    setEditingRmUnit(rm.unit)
  }

  function handleSaveEditRm() {
    if (!editingRmId || !editingRmName.trim()) return
    const updated = rawMaterials.map(rm =>
      rm.id === editingRmId ? { ...rm, name: editingRmName.trim(), price: parseFloat(editingRmPrice) || 0, unit: editingRmUnit } : rm
    )
    persistRM(updated)
    setEditingRmId(null); setEditingRmName(''); setEditingRmPrice('')
  }

  function handleRemoveRawMaterial(id: string) { persistRM(rawMaterials.filter(rm => rm.id !== id)) }

  // 🧮 CÁLCULOS FINANCEIROS DO PRODUTO ATIVO NO FORM
  const totalFixedCostsGlobal = fixedCosts.reduce((acc, fc) => acc + fc.value, 0)
  const livePrice = parseFloat(sellingPrice) || 0
  const liveVol   = Math.max(parseFloat(projectedVolume) || 1, 1)
  const taxPct    = parseFloat(taxRateOnSales) || 0
  
  const taxAmountPerUnit = livePrice * (taxPct / 100)
  const liveProjRev = livePrice * liveVol

  let otherProjRev = 0
  breakdowns.forEach(b => {
    if (b.id !== selectedId) {
      const bPrice = parseFloat(b.sellingPrice || b.selling_price) || 0
      const bVol = getSavedVolume(b)
      otherProjRev += (bPrice * bVol)
    }
  })

  const totalProjRev = liveProjRev + otherProjRev
  const currentProductWeight = totalProjRev > 0 ? (liveProjRev / totalProjRev) : (liveProjRev > 0 ? 1 : 0)
  const allocatedFixedCost = totalFixedCostsGlobal * (currentProductWeight || 1)
  const dilutedFixedCostPerUnit = liveVol > 0 ? allocatedFixedCost / liveVol : 0

  const variableTotalCost = blocks.reduce((acc, b) => {
    if (b.subItems && b.subItems.length > 0) {
      return acc + b.subItems.reduce((sAcc, sub) => sAcc + (sub.totalCost || 0), 0)
    }
    return acc + (b.currentCost || 0)
  }, 0)

  const curTotalCost = variableTotalCost + dilutedFixedCostPerUnit + taxAmountPerUnit

  // 📊 CONSOLIDAÇÃO REAL DO PORTFÓLIO (INCLUINDO CUSTOS VARIÁVEIS DE CADA ITEM)
  const portfolioTotalRev = breakdowns.reduce((acc, b) => {
    const p = parseFloat(b.sellingPrice || b.selling_price) || 0
    const v = getSavedVolume(b)
    return acc + (p * v)
  }, 0)

  const portfolioTotalVol = breakdowns.reduce((acc, b) => acc + getSavedVolume(b), 0)

  // Custo Variável Total Somado de Todos os Produtos no Portfólio
  const portfolioTotalVarCostMonth = breakdowns.reduce((acc, b) => {
    const v = getSavedVolume(b)
    const itemVarUnit = Array.isArray(b.blocks) 
      ? b.blocks.reduce((bAcc: number, bl: any) => {
          if (bl.subItems && bl.subItems.length > 0) {
            return bAcc + bl.subItems.reduce((sAcc: number, s: any) => sAcc + (s.totalCost || 0), 0)
          }
          return bAcc + (bl.currentCost || 0)
        }, 0)
      : 0
    return acc + (itemVarUnit * v)
  }, 0)

  // Custo Total Mensal (Insumos/Variáveis + OPEX Fixo)
  const portfolioTotalCostMonth = portfolioTotalVarCostMonth + totalFixedCostsGlobal
  
  // Custo Médio Ponderado por Unidade
  const portfolioAvgUnitCost = portfolioTotalVol > 0 ? (portfolioTotalCostMonth / portfolioTotalVol) : 0
  const portfolioAvgPrice = portfolioTotalVol > 0 ? (portfolioTotalRev / portfolioTotalVol) : 0
  
  const portfolioTotalProfitMonth = portfolioTotalRev - portfolioTotalCostMonth
  const portfolioAvgProfitPerUnit = portfolioTotalVol > 0 ? (portfolioTotalProfitMonth / portfolioTotalVol) : 0
  const portfolioMarginPct = portfolioTotalRev > 0 ? ((portfolioTotalProfitMonth / portfolioTotalRev) * 100) : 0

  // Break-even Global (Considerando a Margem de Contribuição Média do Portfólio)
  const portfolioAvgVarUnitCost = portfolioTotalVol > 0 ? (portfolioTotalVarCostMonth / portfolioTotalVol) : 0
  const portfolioAvgContribMargin = portfolioAvgPrice - portfolioAvgVarUnitCost
  const portfolioBreakEven = portfolioAvgContribMargin > 0 ? Math.ceil(totalFixedCostsGlobal / portfolioAvgContribMargin) : 0

  const displayRevenue = portfolioTotalRev
  const displayPrice = portfolioAvgPrice
  const displayVolume = portfolioTotalVol
  const displayUnitCost = portfolioAvgUnitCost
  const displayProfit = portfolioAvgProfitPerUnit
  const displayMarginPct = portfolioMarginPct
  const displayBreakEven = portfolioBreakEven

  const handleSellingPriceChange = (val: string) => {
    setSellingPrice(val)
    const price = parseFloat(val) || 0
    if (curTotalCost > 0 && price > 0) {
      const profit = price - curTotalCost
      setMarkupPercent(((profit / curTotalCost) * 100).toFixed(1))
    }
  }

  const handleMarkupChange = (val: string) => {
    setMarkupPercent(val)
    const mk = parseFloat(val) || 0
    const baseCostBeforeTax = variableTotalCost + dilutedFixedCostPerUnit
    if (baseCostBeforeTax > 0) {
      const calculatedPrice = (baseCostBeforeTax * (1 + mk / 100)) / (1 - taxPct / 100 || 1)
      setSellingPrice(calculatedPrice.toFixed(2))
    }
  }

  function handleAddSubItem(blockId: string) {
    if (!subName.trim()) return
    const qty = parseFloat(subQty) || 1
    const scrap = parseFloat(subScrapRate) || 0
    const newSub: DetailedSubItem = {
      id: Date.now().toString(),
      name: `${subName.trim()} (${qty} ${subUnit})`,
      quantity: qty,
      unitCost: calculatedSubCost / (qty || 1),
      totalCost: calculatedSubCost,
      scrapRate: scrap
    }

    setBlocks(prev => prev.map(b => {
      if (b.id === blockId) {
        const updatedSub = [...(b.subItems || []), newSub]
        return { ...b, subItems: updatedSub, currentCost: updatedSub.reduce((sum, s) => sum + s.totalCost, 0) }
      }
      return b
    }))

    setSelectedRmId(''); setSubName(''); setSubQty('1'); setSubScrapRate('0'); setCalculatedSubCost(0)
  }

  function handleRemoveSubItem(blockId: string, subId: string) {
    setBlocks(prev => prev.map(b => {
      if (b.id === blockId) {
        const updatedSub = (b.subItems || []).filter(s => s.id !== subId)
        return { ...b, subItems: updatedSub, currentCost: updatedSub.reduce((sum, s) => sum + s.totalCost, 0) }
      }
      return b
    }))
  }

  function handleAddBlock(nameToAdd: string) {
    if (!nameToAdd.trim()) return
    setBlocks(prev => [...prev, { id: Date.now().toString(), name: nameToAdd.trim(), currentCost: 0, targetCost: 0, subItems: [] }])
    setCustomCategory('')
  }

  function handleRemoveBlock(id: string) { setBlocks(prev => prev.filter(b => b.id !== id)) }

  async function handleSave(e?: React.FormEvent) {
    e?.preventDefault()
    const activeOrgId = orgId || user?.id
    if (!activeOrgId) { setAviso({ tipo: 'erro', texto: 'Sessão expirada. Faça login novamente.' }); return }
    const price = parseFloat(sellingPrice) || 0
    if (!productName.trim() || price <= 0) {
      setAviso({ tipo: 'erro', texto: 'Informe o nome do produto e um preço de venda maior que zero.' })
      return
    }

    const numericVol = parseFloat(projectedVolume) || 100

    setSalvando(true)
    const res = await saveCostBreakdown({
      id: selectedId || undefined,
      productName: productName.trim(),
      sellingPrice: price,
      projectedVolume: numericVol,
      taxRatePct: parseFloat(taxRateOnSales) || 0,
      blocks,
      organizationId: activeOrgId,
    })
    setSalvando(false)

    if (res.success) {
      const savedId = res.data?.id || selectedId
      const updated = await getBreakdownsByOrganization(activeOrgId)
      if (updated.success && updated.data) {
        setBreakdowns(updated.data)
        const newlySaved = updated.data.find((item: any) => item.id === savedId) || res.data
        loadBreakdownIntoForm(newlySaved)
      }
      setAviso({ tipo: 'ok', texto: 'Análise salva.' })
    } else {
      setAviso({ tipo: 'erro', texto: res.error || 'Erro ao salvar a análise.' })
    }
  }

  async function handleDelete(id: string) {
    if (!confirm('Excluir esta análise? Mesas já abertas a partir dela continuam existindo.')) return
    const activeOrgId = orgId || user?.id
    const res = await deleteCostBreakdown(id)
    if (res.success && activeOrgId) {
      const updated = await getBreakdownsByOrganization(activeOrgId)
      if (updated.success && updated.data) {
        setBreakdowns(updated.data)
        if (selectedId === id) resetForm()
      }
    }
  }

  const nomeUsuario = (user?.user_metadata?.nome_completo as string | undefined)?.split(' ')[0] ?? user?.email?.split('@')[0] ?? 'Executivo'

  if (carregando) return <PageSpinner />

  // Meta de negociação da ficha em edição (valores por unidade)
  const metaForm = suggestTargetPrice({ sellingPrice: livePrice, blocks })
  const savedForMesa = breakdowns.find(x => x.id === mesaBaseId)
  const metaSalva = savedForMesa
    ? suggestTargetPrice({ sellingPrice: Number(savedForMesa.sellingPrice) || 0, blocks: savedForMesa.blocks || [] })
    : null

  function abrirModalMesa(b: any) {
    const m = suggestTargetPrice({ sellingPrice: Number(b.sellingPrice) || 0, blocks: b.blocks || [] })
    if (!m.targetPrice) {
      setAviso({ tipo: 'erro', texto: m.reason || 'Defina o custo alvo para abrir a mesa.' })
      return
    }
    setMesaBaseId(b.id)
    setMesaQtd(String(getSavedVolume(b)))
    setMesaAlvo(String(m.targetPrice))
    setMesaPrazo('15')
    setMesaRascunho(false)
    setMesaModal(true)
  }

  async function confirmarMesa() {
    if (!savedForMesa) return
    setCriandoMesa(true)
    const res = await createDealFromBreakdown({
      breakdownId: savedForMesa.id,
      quantity: parseInt(mesaQtd) || 1,
      dueInDays: parseInt(mesaPrazo) || 15,
      targetUnitPrice: parseFloat(mesaAlvo.replace(',', '.')) || undefined,
      draft: mesaRascunho,
    })
    setCriandoMesa(false)
    if (res.success) router.push('/dashboard/empresa')
    else setAviso({ tipo: 'erro', texto: res.error || 'Não foi possível abrir a mesa.' })
    setMesaModal(false)
  }

  return (
    <>
      <style>{`
        .font-mono { font-family: ui-monospace, 'SF Mono', 'JetBrains Mono', Menlo, monospace; font-variant-numeric: tabular-nums; }

        .card { background: ${TOKENS.bgCard}; border-radius: 24px; box-shadow: 0 0 0 1px ${TOKENS.border}; }
        .card-header { padding: 20px 24px; border-bottom: 1px solid ${TOKENS.border}; }
        .card-body { padding: 24px; }

        .input-b2b { background: #fff; border: 1px solid ${TOKENS.border}; color: ${TOKENS.textMain}; border-radius: 12px; padding: 10px 14px; font-size: 13px; font-weight: 500; outline: none; transition: all 0.15s; width: 100%; }
        .input-b2b:focus { border-color: ${TOKENS.primary}; box-shadow: 0 0 0 3px rgba(4,120,87,0.12); }

        .btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; border-radius: 980px; font-size: 13px; font-weight: 600; cursor: pointer; transition: all 0.15s; padding: 10px 18px; border: none; }
        .btn:disabled { opacity: .55; cursor: not-allowed; }
        .btn-primary { background: ${TOKENS.primary}; color: #fff; }
        .btn-primary:hover:not(:disabled) { background: ${TOKENS.primaryHover}; }
        .btn-outline { background: #fff; border: 1px solid ${TOKENS.borderLight}; color: ${TOKENS.textMain}; }
        .btn-outline:hover:not(:disabled) { background: ${TOKENS.bgCardElevated}; }
        .btn-ghost { background: transparent; color: ${TOKENS.textMuted}; padding: 6px 10px; border: none; cursor: pointer; border-radius: 8px; }
        .btn-ghost:hover { background: ${TOKENS.bgCardElevated}; color: ${TOKENS.textMain}; }
        .btn-danger { background: ${TOKENS.dangerLight}; color: ${TOKENS.danger}; border: 1px solid rgba(220, 38, 38, 0.2); }

        .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 16px; }
        .kpi-card { background: ${TOKENS.bgApp}; border-radius: 16px; padding: 16px; display: flex; flex-direction: column; justify-content: center; position: relative; overflow: hidden; }
        .kpi-card::before { content: ''; position: absolute; top: 0; left: 0; width: 4px; height: 100%; background: ${TOKENS.border}; }
        .kpi-card.positive::before { background: ${TOKENS.primary}; }
        .kpi-card.negative::before { background: ${TOKENS.danger}; }

        .bom-table { width: 100%; border-collapse: collapse; margin-top: 12px; }
        .bom-table th { text-align: left; padding: 8px 12px; font-size: 11px; font-weight: 700; color: ${TOKENS.textMuted}; border-bottom: 1px solid ${TOKENS.border}; text-transform: uppercase; letter-spacing: 0.05em; }
        .bom-table td { padding: 10px 12px; font-size: 13px; color: ${TOKENS.textMain}; border-bottom: 1px solid ${TOKENS.border}; }
        .bom-table tr:last-child td { border-bottom: none; }

        .bd-two { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 24px; margin-bottom: 24px; }
        .bd-scroll { overflow-x: auto; }
      `}</style>

      <AppShell
        active="breakdown"
        userName={nomeUsuario}
        userEmail={user?.email}
        onLogout={async () => { await supabase.auth.signOut(); router.replace('/login') }}
        title="AI Breakdown"
        subtitle="Custo real do produto e preço alvo para a negociação"
        actions={
          <>
            <button type="button" onClick={resetForm} className="btn btn-outline">Nova análise</button>
            <button type="button" onClick={() => handleSave()} disabled={salvando} className="btn btn-primary">{salvando ? 'Salvando…' : 'Salvar análise'}</button>
          </>
        }
      >
        <div>
          {aviso && (
            <div
              role="status"
              style={{
                marginBottom: 20, padding: '12px 16px', borderRadius: 16, fontSize: 13, fontWeight: 600,
                display: 'flex', justifyContent: 'space-between', gap: 12,
                background: aviso.tipo === 'ok' ? '#ECFDF5' : '#FEF2F2',
                color: aviso.tipo === 'ok' ? '#065F46' : '#991B1B',
                boxShadow: `0 0 0 1px ${aviso.tipo === 'ok' ? '#A7F3D0' : '#FECACA'}`,
              }}
            >
              <span>{aviso.texto}</span>
              <button type="button" onClick={() => setAviso(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', fontWeight: 700 }}>✕</button>
            </div>
          )}

          {/* DASHBOARD DE KPIs CONSOLIDADO DO PORTFÓLIO (INCLUI CUSTOS DE INSUMOS) */}
          <section className="card" style={{ marginBottom: '32px' }}>
            <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ fontSize: 15, margin: 0, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ color: TOKENS.primary }}>⚡</span> Painel de Viabilidade & Margem Real (Consolidado)
              </h2>
              <span style={{ fontSize: 12, color: TOKENS.textMuted }}>Portfólio Completo ({breakdowns.length} Produtos)</span>
            </div>
            <div className="card-body">
              <div className="kpi-grid">
                <div className="kpi-card">
                  <span style={{ fontSize: 11, fontWeight: 700, color: TOKENS.textMuted, textTransform: 'uppercase' }}>Faturamento Proj. Total</span>
                  <p className="font-mono" style={{ fontSize: 24, fontWeight: 800, color: TOKENS.textMain, margin: '8px 0 4px' }}>{brl(displayRevenue)}</p>
                  <span style={{ fontSize: 12, color: TOKENS.textMuted }}>{displayVolume.toLocaleString('pt-BR')} un/mês no portfólio</span>
                </div>
                
                <div className="kpi-card">
                  <span style={{ fontSize: 11, fontWeight: 700, color: TOKENS.textMuted, textTransform: 'uppercase' }}>Ticket Médio Geral</span>
                  <p className="font-mono" style={{ fontSize: 24, fontWeight: 800, color: TOKENS.textMain, margin: '8px 0 4px' }}>{brl(displayPrice)}</p>
                  <span style={{ fontSize: 12, color: TOKENS.textMuted }}>Preço Médio Ponderado</span>
                </div>

                <div className={`kpi-card ${displayMarginPct >= 0 ? 'positive' : 'negative'}`}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: TOKENS.textMuted, textTransform: 'uppercase' }}>Margem Média do Portfólio</span>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, margin: '8px 0 4px' }}>
                    <p className="font-mono" style={{ fontSize: 24, fontWeight: 800, color: displayMarginPct >= 0 ? TOKENS.primary : TOKENS.danger, margin: 0 }}>{pct(displayMarginPct)}</p>
                  </div>
                  <span style={{ fontSize: 12, color: TOKENS.textMuted }}>{brl(displayProfit)} / unidade (Líquida)</span>
                </div>

                <div className="kpi-card">
                  <span style={{ fontSize: 11, fontWeight: 700, color: TOKENS.textMuted, textTransform: 'uppercase' }}>Custo Médio Unitário</span>
                  <p className="font-mono" style={{ fontSize: 24, fontWeight: 800, color: TOKENS.textMain, margin: '8px 0 4px' }}>{brl(displayUnitCost)}</p>
                  <span style={{ fontSize: 12, color: TOKENS.textMuted }}>Insumos + Absorção Fixo</span>
                </div>

                <div className="kpi-card">
                  <span style={{ fontSize: 11, fontWeight: 700, color: TOKENS.textMuted, textTransform: 'uppercase' }}>Break-Even Global</span>
                  <p className="font-mono" style={{ fontSize: 24, fontWeight: 800, color: TOKENS.textMain, margin: '8px 0 4px' }}>{displayBreakEven.toLocaleString('pt-BR')} un</p>
                  <span style={{ fontSize: 12, color: TOKENS.textMuted }}>Volume para Cobrir OPEX Fixo</span>
                </div>
              </div>
            </div>
          </section>

          {/* FORMULÁRIOS DE ENTRADA (CUSTOS FIXOS, PARÂMETROS COMERCIAIS & BANCO DE INSUMOS) */}
          <div className="bd-two">
            
            {/* 1. CUSTOS FIXOS (OPEX) */}
            <section className="card">
              <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 style={{ fontSize: 15, margin: 0, fontWeight: 700 }}>1. Estrutura de Custos Fixos (OPEX)</h2>
                <span style={{ fontSize: 12, background: TOKENS.bgCardElevated, padding: '4px 10px', borderRadius: 12, fontWeight: 700 }}>Total Fixo: <span style={{ color: TOKENS.primary }}>{brl(totalFixedCostsGlobal)}</span></span>
              </div>
              <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input type="text" className="input-b2b" placeholder="Descrição (Ex: Aluguel Galpão)" value={newFcName} onChange={e => setNewFcName(e.target.value)} />
                  <input type="number" className="input-b2b" style={{ width: 120 }} placeholder="R$ Mensal" value={newFcValue} onChange={e => setNewFcValue(e.target.value)} />
                  <button type="button" className="btn btn-outline" onClick={handleAddFixedCost}>+ Add</button>
                </div>
                <div style={{ overflowY: 'auto', maxHeight: '220px', background: TOKENS.bgApp, borderRadius: 8, border: `1px solid ${TOKENS.border}` }}>
                  {fixedCosts.map(fc => (
                    <div key={fc.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 16px', borderBottom: `1px solid ${TOKENS.border}` }}>
                      {editingFcId === fc.id ? (
                        <div style={{ display: 'flex', gap: 8, width: '100%' }}>
                          <input type="text" className="input-b2b" style={{ padding: '4px 8px' }} value={editingFcName} onChange={e => setEditingFcName(e.target.value)} />
                          <input type="number" className="input-b2b" style={{ padding: '4px 8px', width: 100 }} value={editingFcValue} onChange={e => setEditingFcValue(e.target.value)} />
                          <button onClick={handleSaveEditFc} className="btn btn-primary" style={{ padding: '4px 8px', fontSize: 11 }}>OK</button>
                          <button onClick={() => setEditingFcId(null)} className="btn btn-outline" style={{ padding: '4px 8px', fontSize: 11 }}>Cancel</button>
                        </div>
                      ) : (
                        <>
                          <span style={{ fontSize: 13 }}>{fc.name}</span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                            <span className="font-mono" style={{ fontSize: 13, color: TOKENS.textMuted }}>{brl(fc.value)}</span>
                            <button onClick={() => handleStartEditFc(fc)} className="btn-ghost" style={{ fontSize: 12, padding: 2 }}>✏️</button>
                            <button onClick={() => handleRemoveFixedCost(fc.id)} className="btn-ghost" style={{ color: TOKENS.danger, padding: 0 }}>✕</button>
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* 2. PARÂMETROS COMERCIAIS */}
            <section className="card">
              <div className="card-header"><h2 style={{ fontSize: 15, margin: 0, fontWeight: 700 }}>2. Parâmetros Comerciais & Tributários</h2></div>
              <div className="card-body" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                <div style={{ gridColumn: 'span 2' }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: TOKENS.textMuted, marginBottom: 8 }}>Nome do Produto / SKU *</label>
                  <input type="text" className="input-b2b" placeholder="Ex: Peça Mecânica CNC 01" value={productName} onChange={e => setProductName(e.target.value)} required />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: TOKENS.textMuted, marginBottom: 8 }}>Preço de Venda (R$)</label>
                  <input type="number" step="0.01" className="input-b2b" placeholder="0.00" value={sellingPrice} onChange={e => handleSellingPriceChange(e.target.value)} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: TOKENS.textMuted, marginBottom: 8 }}>Markup Aplicado (%)</label>
                  <input type="number" step="0.1" className="input-b2b" style={{ borderColor: TOKENS.primary, color: TOKENS.primary }} value={markupPercent} onChange={e => handleMarkupChange(e.target.value)} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: TOKENS.textMuted, marginBottom: 8 }}>Vendas/Mês Projetada (un/mês)</label>
                  <input type="number" min="1" className="input-b2b" value={projectedVolume} onChange={e => setProjectedVolume(e.target.value)} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: TOKENS.textMuted, marginBottom: 8 }}>Impostos Faturados (%)</label>
                  <input type="number" step="0.1" className="input-b2b" value={taxRateOnSales} onChange={e => setTaxRateOnSales(e.target.value)} />
                </div>
              </div>
            </section>
          </div>

          {/* BANCO DE INSUMOS & MATÉRIAS-PRIMAS */}
          <section className="card" style={{ marginBottom: '32px' }}>
            <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ fontSize: 15, margin: 0, fontWeight: 700 }}>📦 Banco Global de Insumos & Matérias-Primas</h2>
              <span style={{ fontSize: 12, color: TOKENS.textMuted }}>{salvandoAjustes ? 'Salvando…' : `${rawMaterials.length} insumos · salvo na sua conta`}</span>
            </div>
            <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {/* Adicionar Insumo */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
                <input type="text" className="input-b2b" placeholder="Nome do Insumo / Matéria-Prima (Ex: Carne Bovina 180g)" value={newRmName} onChange={e => setNewRmName(e.target.value)} />
                <input type="number" step="0.01" className="input-b2b" placeholder="Preço (R$)" value={newRmPrice} onChange={e => setNewRmPrice(e.target.value)} />
                <select className="input-b2b" value={newRmUnit} onChange={e => setNewRmUnit(e.target.value)}>
                  {UNIDADES_MEDIDA.map(u => <option key={u.code} value={u.code}>{u.code}</option>)}
                </select>
                <button type="button" onClick={handleAddRawMaterial} className="btn btn-outline">+ Add Insumo</button>
              </div>

              {/* Tabela de Insumos Cadastrados com Edição Inline */}
              <div className="bd-scroll" style={{ background: TOKENS.bgApp, borderRadius: 8, border: `1px solid ${TOKENS.border}` }}>
                <table className="bom-table">
                  <thead>
                    <tr>
                      <th>Insumo / Matéria-Prima</th>
                      <th style={{ width: '20%' }}>Unidade</th>
                      <th style={{ width: '25%', textAlign: 'right' }}>Preço de Custo</th>
                      <th style={{ width: '15%', textAlign: 'right' }}>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rawMaterials.map(rm => (
                      <tr key={rm.id}>
                        {editingRmId === rm.id ? (
                          <>
                            <td>
                              <input type="text" className="input-b2b" style={{ padding: '4px 8px' }} value={editingRmName} onChange={e => setEditingRmName(e.target.value)} />
                            </td>
                            <td>
                              <select className="input-b2b" style={{ padding: '4px 8px' }} value={editingRmUnit} onChange={e => setEditingRmUnit(e.target.value)}>
                                {UNIDADES_MEDIDA.map(u => <option key={u.code} value={u.code}>{u.code}</option>)}
                              </select>
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              <input type="number" step="0.01" className="input-b2b" style={{ padding: '4px 8px', width: 120, textAlign: 'right' }} value={editingRmPrice} onChange={e => setEditingRmPrice(e.target.value)} />
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
                                <button onClick={handleSaveEditRm} className="btn btn-primary" style={{ padding: '4px 8px', fontSize: 11 }}>OK</button>
                                <button onClick={() => setEditingRmId(null)} className="btn btn-outline" style={{ padding: '4px 8px', fontSize: 11 }}>Cancel</button>
                              </div>
                            </td>
                          </>
                        ) : (
                          <>
                            <td style={{ fontWeight: 600 }}>{rm.name}</td>
                            <td><span style={{ background: TOKENS.bgCardElevated, padding: '2px 8px', borderRadius: 4, fontSize: 11 }}>{rm.unit}</span></td>
                            <td className="font-mono" style={{ textAlign: 'right', fontWeight: 700, color: TOKENS.primary }}>{brl(rm.price)} / {rm.unit}</td>
                            <td style={{ textAlign: 'right' }}>
                              <button onClick={() => handleStartEditRm(rm)} className="btn-ghost" style={{ fontSize: 12, padding: '2px 6px' }}>✏️</button>
                              <button onClick={() => handleRemoveRawMaterial(rm.id)} className="btn-ghost" style={{ color: TOKENS.danger, padding: '2px 6px' }}>✕</button>
                            </td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* ESTRUTURA DE CUSTOS (BOM) */}
          <section className="card" style={{ marginBottom: '32px' }}>
            <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h2 style={{ fontSize: 15, margin: 0, fontWeight: 700 }}>3. Engenharia de Custos (Cost Breakdown & BOM)</h2>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <select value={selectedRmId} onChange={(e) => { if (e.target.value) handleAddBlock(e.target.value); e.target.value = ''; }} className="input-b2b" style={{ width: 'auto' }}>
                  <option value="">+ Bloco Padrão</option>
                  {BLOCOS_SUGERIDOS.map(b => <option key={b} value={b}>{b}</option>)}
                </select>
                <input type="text" className="input-b2b" placeholder="Novo bloco..." value={customCategory} onChange={e => setCustomCategory(e.target.value)} style={{ width: 200 }} />
                <button type="button" onClick={() => handleAddBlock(customCategory)} className="btn btn-outline">Criar</button>
              </div>
            </div>

            <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
              {blocks.map(b => (
                <div key={b.id} style={{ border: `1px solid ${TOKENS.borderLight}`, borderRadius: 12, overflow: 'hidden' }}>
                  <div style={{ background: TOKENS.bgCardElevated, padding: '12px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    {editingBlockId === b.id ? (
                      <div style={{ display: 'flex', gap: 8 }}>
                        <input type="text" className="input-b2b" value={editingBlockName} onChange={e => setEditingBlockName(e.target.value)} style={{ padding: '4px 8px', width: 200 }} />
                        <button type="button" onClick={() => {
                          if (!editingBlockName.trim()) return
                          setBlocks(prev => prev.map(bl => bl.id === b.id ? { ...bl, name: editingBlockName.trim() } : bl))
                          setEditingBlockId(null); setEditingBlockName('')
                        }} className="btn btn-primary" style={{ padding: '4px 10px', fontSize: 11 }}>OK</button>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <h3 style={{ fontSize: 14, margin: 0, fontWeight: 700 }}>{b.name}</h3>
                        <button onClick={() => { setEditingBlockId(b.id); setEditingBlockName(b.name) }} className="btn-ghost" style={{ fontSize: 11, padding: 2 }}>✏️</button>
                      </div>
                    )}
                    <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
                      <span className="font-mono" style={{ fontSize: 14, fontWeight: 800 }}>Atual: {brl(blockCurrent(b))}</span>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, color: TOKENS.textMuted }}>
                        Alvo
                        <input
                          type="number" step="0.01" min="0" className="input-b2b"
                          style={{ width: 100, padding: '6px 8px' }}
                          placeholder={blockCurrent(b).toFixed(2)}
                          value={b.targetCost ? b.targetCost : ''}
                          onChange={e => {
                            const v = parseFloat(e.target.value)
                            setBlocks(prev => prev.map(x => x.id === b.id ? { ...x, targetCost: Number.isFinite(v) && v > 0 ? v : 0 } : x))
                          }}
                        />
                      </label>
                      {b.targetCost > 0 && blockCurrent(b) > b.targetCost && (
                        <span style={{ fontSize: 11, fontWeight: 700, color: TOKENS.primary, background: TOKENS.primaryLight, padding: '3px 8px', borderRadius: 12 }}>
                          −{pct(((blockCurrent(b) - b.targetCost) / blockCurrent(b)) * 100)}
                        </span>
                      )}
                      <button onClick={() => handleRemoveBlock(b.id)} className="btn-ghost" style={{ color: TOKENS.danger }}>✕</button>
                    </div>
                  </div>

                  <div style={{ padding: '16px 20px', background: TOKENS.bgApp }}>
                    <table className="bom-table">
                      <thead>
                        <tr>
                          <th>Insumo</th>
                          <th style={{ width: '15%' }}>Qtd</th>
                          <th style={{ width: '15%' }}>Refugo (%)</th>
                          <th style={{ width: '20%', textAlign: 'right' }}>Custo Total</th>
                          <th style={{ width: '5%' }}></th>
                        </tr>
                      </thead>
                      <tbody>
                        {b.subItems?.map(sub => (
                          <tr key={sub.id}>
                            <td>{sub.name}</td>
                            <td className="font-mono">{sub.quantity}</td>
                            <td className="font-mono">{(sub as DetailedSubItem).scrapRate || 0}%</td>
                            <td className="font-mono" style={{ textAlign: 'right', fontWeight: 600 }}>{brl(sub.totalCost)}</td>
                            <td style={{ textAlign: 'right' }}><button onClick={() => handleRemoveSubItem(b.id, sub.id)} className="btn-ghost" style={{ color: TOKENS.danger }}>✕</button></td>
                          </tr>
                        ))}
                        <tr style={{ background: TOKENS.bgApp }}>
                          <td>
                            <div style={{ display: 'flex', gap: 8 }}>
                              <select value={selectedRmId} onChange={e => setSelectedRmId(e.target.value)} className="input-b2b" style={{ padding: '6px' }}>
                                <option value="">+ Do banco...</option>
                                {rawMaterials.map(rm => <option key={rm.id} value={rm.id}>{rm.name} ({brl(rm.price)}/{rm.unit})</option>)}
                              </select>
                              <input type="text" placeholder="Nome avulso" value={subName} onChange={e => { setSubName(e.target.value); setSelectedRmId('') }} className="input-b2b" style={{ padding: '6px' }} />
                            </div>
                          </td>
                          <td>
                            <div style={{ display: 'flex', gap: 4 }}>
                              <input type="number" step="0.001" value={subQty} onChange={e => setSubQty(e.target.value)} className="input-b2b" style={{ padding: '6px' }} />
                              <select value={subUnit} onChange={e => setSubUnit(e.target.value)} className="input-b2b" style={{ padding: '6px' }}>
                                {UNIDADES_MEDIDA.map(u => <option key={u.code} value={u.code}>{u.code}</option>)}
                              </select>
                            </div>
                          </td>
                          <td><input type="number" step="0.1" value={subScrapRate} onChange={e => setSubScrapRate(e.target.value)} className="input-b2b" style={{ padding: '6px' }} /></td>
                          <td className="font-mono" style={{ textAlign: 'right', color: TOKENS.primary, fontWeight: 700 }}>{brl(calculatedSubCost)}</td>
                          <td style={{ textAlign: 'right' }}><button onClick={() => handleAddSubItem(b.id)} className="btn btn-outline" style={{ padding: '4px 8px', fontSize: 11 }}>Add</button></td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* META DE NEGOCIAÇÃO */}
          <section className="card" style={{ marginBottom: '32px' }}>
            <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <h2 style={{ fontSize: 15, margin: 0, fontWeight: 700 }}>4. Meta de negociação</h2>
              <span style={{ fontSize: 12, color: TOKENS.textMuted }}>Por unidade, desta ficha</span>
            </div>
            <div className="card-body">
              <div className="kpi-grid">
                <div className="kpi-card">
                  <span style={{ fontSize: 11, fontWeight: 700, color: TOKENS.textMuted, textTransform: 'uppercase' }}>Custo atual</span>
                  <p className="font-mono" style={{ fontSize: 22, fontWeight: 800, margin: '8px 0 0' }}>{brl(totalCurrent(blocks))}</p>
                </div>
                <div className="kpi-card">
                  <span style={{ fontSize: 11, fontWeight: 700, color: TOKENS.textMuted, textTransform: 'uppercase' }}>Custo alvo</span>
                  <p className="font-mono" style={{ fontSize: 22, fontWeight: 800, margin: '8px 0 0' }}>{brl(totalTarget(blocks))}</p>
                </div>
                <div className={`kpi-card ${metaForm.potential > 0 ? 'positive' : ''}`}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: TOKENS.textMuted, textTransform: 'uppercase' }}>Economia por unidade</span>
                  <p className="font-mono" style={{ fontSize: 22, fontWeight: 800, margin: '8px 0 0', color: metaForm.potential > 0 ? TOKENS.primary : TOKENS.textMain }}>{brl(metaForm.potential)}</p>
                  <span style={{ fontSize: 12, color: TOKENS.textMuted }}>{brl(metaForm.potential * liveVol)} por mês no volume projetado</span>
                </div>
                <div className={`kpi-card ${metaForm.targetPrice ? 'positive' : ''}`}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: TOKENS.textMuted, textTransform: 'uppercase' }}>Preço alvo sugerido</span>
                  <p className="font-mono" style={{ fontSize: 22, fontWeight: 800, margin: '8px 0 0', color: metaForm.targetPrice ? TOKENS.primary : TOKENS.textMuted }}>
                    {metaForm.targetPrice ? brl(metaForm.targetPrice) : '—'}
                  </p>
                  {metaForm.targetPrice && <span style={{ fontSize: 12, color: TOKENS.textMuted }}>{pct(metaForm.savingPct)} abaixo do preço atual</span>}
                </div>
              </div>

              {!metaForm.targetPrice && metaForm.reason && (
                <p style={{ fontSize: 13, color: TOKENS.textMuted, margin: '16px 0 0' }}>{metaForm.reason}</p>
              )}
              {curTotalCost > livePrice && livePrice > 0 && (
                <p style={{ fontSize: 13, color: TOKENS.danger, fontWeight: 600, margin: '12px 0 0' }}>
                  Atenção: o custo total ({brl(curTotalCost)}) está acima do preço de venda ({brl(livePrice)}).
                </p>
              )}

              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginTop: 20 }}>
                <button
                  type="button" className="btn btn-primary"
                  disabled={!selectedId || !metaForm.targetPrice}
                  onClick={() => { const b = breakdowns.find(x => x.id === selectedId); if (b) abrirModalMesa(b) }}
                >
                  Abrir mesa no Deal Desk
                </button>
                <span style={{ fontSize: 12, color: TOKENS.textMuted }}>
                  {!selectedId ? 'Salve a análise para poder abrir a mesa.' : 'A mesa usa a última versão salva da análise.'}
                </span>
              </div>
            </div>
          </section>

          {/* PORTFÓLIO DE PRODUTOS COM MINI RESUMO EXECUTIVO */}
          <section className="card">
            <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ fontSize: 15, margin: 0, fontWeight: 700 }}>📚 Portfólio de Produtos / Fichas Gravadas</h2>
              <span style={{ fontSize: 12, color: TOKENS.textMuted }}>
                Faturamento Total Projeção: <strong style={{ color: TOKENS.primary }}>{brl(portfolioTotalRev)}</strong>
              </span>
            </div>
            <div className="card-body">
              {breakdowns.length === 0 ? (
                <p style={{ fontSize: 13, color: TOKENS.textMuted, textAlign: 'center', margin: '40px 0' }}>Nenhum produto cadastrado no portfólio.</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {breakdowns.map(b => {
                    const itemVol = getSavedVolume(b)
                    const itemPrice = parseFloat(b.sellingPrice || b.selling_price) || 0
                    const itemRev = itemPrice * itemVol
                    
                    // Representatividade no Faturamento (%)
                    const shareOfRevenue = portfolioTotalRev > 0 ? (itemRev / portfolioTotalRev) * 100 : 0

                    // Custos Variáveis dos Insumos
                    const itemVarCost = Array.isArray(b.blocks) 
                      ? b.blocks.reduce((acc: number, bl: any) => {
                          if (bl.subItems && bl.subItems.length > 0) {
                            return acc + bl.subItems.reduce((sAcc: number, s: any) => sAcc + (s.totalCost || 0), 0)
                          }
                          return acc + (bl.currentCost || 0)
                        }, 0)
                      : 0

                    // Absorção de Custo Fixo Proporcional ao Share de Faturamento
                    const itemAllocatedFixed = totalFixedCostsGlobal * (shareOfRevenue / 100)
                    const itemFixedUnit = itemVol > 0 ? itemAllocatedFixed / itemVol : 0
                    
                    // Custo Unitário Total e Lucro
                    const itemTotalUnitCost = itemVarCost + itemFixedUnit
                    const itemProfit = itemPrice - itemTotalUnitCost
                    const itemMarginPct = itemPrice > 0 ? (itemProfit / itemPrice) * 100 : 0
                    const itemMarkup = itemTotalUnitCost > 0 ? (itemProfit / itemTotalUnitCost) * 100 : 0

                    return (
                      <div 
                        key={b.id} 
                        style={{ 
                          padding: '16px 20px', 
                          background: selectedId === b.id ? TOKENS.bgCardElevated : TOKENS.bgApp, 
                          border: `1px solid ${selectedId === b.id ? TOKENS.primary : TOKENS.border}`, 
                          borderRadius: 12, 
                          transition: 'all 0.2s',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 12
                        }}
                      >
                        {/* Linha Superior: Nome, Volume, Share do Fat. e Ações */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <p style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>
                              {b.productName || b.product_name}
                            </p>
                            <span style={{ fontSize: 12, color: TOKENS.primary, fontWeight: 600, background: TOKENS.primaryLight, padding: '2px 8px', borderRadius: 12 }}>
                              {itemVol.toLocaleString('pt-BR')} un/mês
                            </span>
                            <span style={{ fontSize: 12, color: TOKENS.textMuted, background: TOKENS.bgCard, padding: '2px 8px', borderRadius: 12, border: `1px solid ${TOKENS.border}` }}>
                              Share Fat: <strong style={{ color: TOKENS.textMain }}>{pct(shareOfRevenue)}</strong>
                            </span>
                          </div>

                          <div style={{ display: 'flex', gap: 8 }}>
                            <button onClick={() => abrirModalMesa(b)} className="btn btn-primary" style={{ padding: '6px 12px', fontSize: 12 }}>
                              Abrir mesa
                            </button>
                            <button onClick={() => loadBreakdownIntoForm(b)} className="btn btn-outline" style={{ padding: '6px 12px', fontSize: 12 }}>
                              Abrir / Editar
                            </button>
                            <button onClick={() => handleDelete(b.id)} className="btn-danger" style={{ padding: '6px 10px', borderRadius: 8, cursor: 'pointer' }}>
                              🗑️
                            </button>
                          </div>
                        </div>

                        {/* Linha Inferior: Mini Resumo Executivo */}
                        <div 
                          className="font-mono"
                          style={{ 
                            display: 'grid', 
                            gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', 
                            gap: 12, 
                            paddingTop: 12, 
                            borderTop: `1px solid ${TOKENS.borderLight}`,
                            fontSize: 12
                          }}
                        >
                          <div>
                            <span style={{ color: TOKENS.textMuted, fontSize: 10, textTransform: 'uppercase', display: 'block' }}>Preço Venda</span>
                            <strong style={{ color: TOKENS.textMain, fontSize: 13 }}>{brl(itemPrice)}</strong>
                          </div>

                          <div>
                            <span style={{ color: TOKENS.textMuted, fontSize: 10, textTransform: 'uppercase', display: 'block' }}>Fat. Proj.</span>
                            <strong style={{ color: TOKENS.primary, fontSize: 13 }}>{brl(itemRev)}</strong>
                          </div>

                          <div>
                            <span style={{ color: TOKENS.textMuted, fontSize: 10, textTransform: 'uppercase', display: 'block' }}>Custo Unit.</span>
                            <strong style={{ color: TOKENS.textMain, fontSize: 13 }}>{brl(itemTotalUnitCost)}</strong>
                          </div>

                          <div>
                            <span style={{ color: TOKENS.textMuted, fontSize: 10, textTransform: 'uppercase', display: 'block' }}>Margem R$</span>
                            <strong style={{ color: itemProfit >= 0 ? TOKENS.primary : TOKENS.danger, fontSize: 13 }}>{brl(itemProfit)}</strong>
                          </div>

                          <div>
                            <span style={{ color: TOKENS.textMuted, fontSize: 10, textTransform: 'uppercase', display: 'block' }}>Margem %</span>
                            <strong style={{ color: itemMarginPct >= 0 ? TOKENS.primary : TOKENS.danger, fontSize: 13 }}>{pct(itemMarginPct)}</strong>
                          </div>

                          <div>
                            <span style={{ color: TOKENS.textMuted, fontSize: 10, textTransform: 'uppercase', display: 'block' }}>Markup %</span>
                            <strong style={{ color: TOKENS.primary, fontSize: 13 }}>{pct(itemMarkup)}</strong>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </section>

        </div>

        {mesaModal && savedForMesa && (
          <div style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgba(15,23,42,.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
            <div className="card" style={{ width: '100%', maxWidth: 480, padding: 28, boxShadow: '0 25px 60px rgba(0,0,0,.25)' }}>
              <h3 style={{ margin: 0, fontSize: 20, fontWeight: 800, letterSpacing: '-0.02em' }}>Abrir mesa no Deal Desk</h3>
              <p style={{ margin: '6px 0 18px', fontSize: 13, color: TOKENS.textMuted }}>
                {savedForMesa.productName}. Preço atual de {brl(Number(savedForMesa.sellingPrice) || 0)} por unidade.
              </p>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: TOKENS.textMuted, marginBottom: 6 }}>Quantidade a negociar</label>
                  <input type="number" min="1" className="input-b2b" value={mesaQtd} onChange={e => setMesaQtd(e.target.value)} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: TOKENS.textMuted, marginBottom: 6 }}>Prazo (dias)</label>
                  <input type="number" min="1" max="120" className="input-b2b" value={mesaPrazo} onChange={e => setMesaPrazo(e.target.value)} />
                </div>
                <div style={{ gridColumn: 'span 2' }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: TOKENS.textMuted, marginBottom: 6 }}>Preço alvo por unidade (R$)</label>
                  <input type="number" step="0.01" className="input-b2b" value={mesaAlvo} onChange={e => setMesaAlvo(e.target.value)} />
                  {metaSalva?.targetPrice && (
                    <p style={{ margin: '6px 0 0', fontSize: 12, color: TOKENS.textMuted }}>
                      Sugestão da análise: {brl(metaSalva.targetPrice)} ({pct(metaSalva.savingPct)} abaixo do preço atual).
                    </p>
                  )}
                </div>
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '16px 0 0', fontSize: 13, fontWeight: 600 }}>
                <input type="checkbox" checked={mesaRascunho} onChange={e => setMesaRascunho(e.target.checked)} />
                Salvar como rascunho (não visível para os Closers)
              </label>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 22 }}>
                <button type="button" className="btn btn-outline" onClick={() => setMesaModal(false)}>Cancelar</button>
                <button type="button" className="btn btn-primary" disabled={criandoMesa} onClick={confirmarMesa}>
                  {criandoMesa ? 'Abrindo…' : mesaRascunho ? 'Salvar rascunho' : 'Abrir mesa'}
                </button>
              </div>
            </div>
          </div>
        )}
      </AppShell>
    </>
  )
}
