import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'

export const metadata: Metadata = {
  title: 'DeuAcordo.com — Negocie com clareza',
  description:
    'Procurement-as-a-Service: descubra quanto o produto realmente custa, negocie com dados e comprove cada real de saving. Success fee de 20% só sobre a economia.',
  openGraph: {
    title: 'DeuAcordo.com — Negocie com clareza',
    description:
      'Descubra o custo real, entre na mesa com dados e comprove cada real de saving.',
    url: 'https://deuacordo.com',
    siteName: 'DeuAcordo.com',
    locale: 'pt_BR',
    type: 'website',
  },
}

const MODULES = [
  { name: 'Deal Desk', on: true },
  { name: 'AI Breakdown', on: true },
  { name: 'Pulse', on: true },
  { name: 'Academy', on: true },
  { name: 'Matrix', on: false },
  { name: 'Risk', on: false },
  { name: 'Auction', on: false },
  { name: 'Benchmark', on: false },
  { name: 'Legal', on: false },
  { name: 'Route', on: false },
  { name: 'Club', on: false },
]

const CSS = `a{color:#047857;text-decoration:none}a:hover{text-decoration:underline}.dc-nv a{color:#0F172A;font-size:13px;opacity:.8}.dc-nv a:hover{opacity:1;text-decoration:none}.bt:hover{background:#065F46!important;text-decoration:none}html{scroll-behavior:smooth}`

export default function Home() {
  return (
    <>
      <style>{CSS}</style>
<div style={{background:'#F8FAFC',color:'#0F172A',fontFamily:"-apple-system,'SF Pro Display','Inter','Helvetica Neue',Arial,sans-serif",WebkitFontSmoothing:'antialiased'}}>

<header style={{position:'sticky',top:'0',zIndex:5,background:'rgba(248,250,252,.82)',backdropFilter:'saturate(180%) blur(20px)',borderBottom:'1px solid #E2E8F0'}}>
<nav style={{maxWidth:'1120px',margin:'0 auto',padding:'0 24px',minHeight:'56px',display:'flex',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',gap:'12px 28px'}}>
<Link href="/" style={{display:'flex',alignItems:'center',gap:'10px',color:'#0F172A',fontWeight:800,fontSize:'19px',letterSpacing:'-.03em'}}><Image src="/logo.png" alt="" width={34} height={34} style={{objectFit:'contain'}} /><span>DeuAcordo<span style={{color:'#047857'}}>.com</span></span></Link>
<div className="dc-nv" style={{display:'flex',flexWrap:'wrap',gap:'8px 28px'}}>
<a href="#modulos">Produto</a><a href="#como">Como funciona</a><a href="#planos">Planos</a><a href="#ecossistema">Ecossistema</a><a href="/academy">Academy</a>
</div>
<div style={{display:'flex',alignItems:'center',gap:'18px'}}>
<a href="/login" style={{color:'#0F172A',fontSize:'13px',fontWeight:500}}>Entrar</a>
<a className="bt" href="/empresa" style={{background:'#047857',color:'#fff',fontSize:'13px',padding:'8px 16px',borderRadius:'980px',fontWeight:600}}>Começar grátis</a>
</div>
</nav>
</header>

<section style={{maxWidth:'1120px',margin:'0 auto',padding:'104px 24px 0',textAlign:'center'}}>
<p style={{margin:'0 auto 20px',display:'inline-block',fontSize:'14px',fontWeight:600,color:'#065F46',background:'#ECFDF5',border:'1px solid #A7F3D0',padding:'7px 14px',borderRadius:'980px'}}>Procurement-as-a-Service para quem compra no Brasil e no mundo</p>
<h1 style={{margin:'0',fontSize:'96px',lineHeight:1.04,fontWeight:700,letterSpacing:'-.045em'}}>Negocie com clareza.</h1>
<p style={{margin:'26px auto 0',maxWidth:'780px',fontSize:'28px',lineHeight:1.25,fontWeight:500,color:'#64748B',letterSpacing:'-.015em'}}>Descubra quanto o produto realmente custa, entre na mesa com dados e comprove cada real de saving.</p>
<div style={{marginTop:'38px',display:'flex',flexWrap:'wrap',justifyContent:'center',alignItems:'center',gap:'16px 28px'}}>
<a className="bt" href="/empresa" style={{background:'#047857',color:'#fff',fontSize:'19px',fontWeight:600,padding:'15px 30px',borderRadius:'980px'}}>Analise um preço grátis</a>
<a href="#como" style={{fontSize:'19px',fontWeight:500}}>Ver como funciona ›</a>
</div>
<p style={{margin:'18px 0 0',fontSize:'14px',color:'#64748B'}}>Grátis para começar · Sem cartão de crédito · Success fee só sobre o saving</p>

<div style={{margin:'72px auto 0',maxWidth:'980px',background:'#fff',borderRadius:'28px',boxShadow:'0 30px 80px rgba(6,95,70,.14),0 0 0 1px #E2E8F0',textAlign:'left',overflow:'hidden'}}>
<div style={{display:'flex',alignItems:'center',gap:'8px',padding:'16px 22px',borderBottom:'1px solid #E2E8F0'}}>
<span style={{width:'12px',height:'12px',borderRadius:'50%',background:'#E2E8F0'}}></span><span style={{width:'12px',height:'12px',borderRadius:'50%',background:'#E2E8F0'}}></span><span style={{width:'12px',height:'12px',borderRadius:'50%',background:'#E2E8F0'}}></span>
<span style={{marginLeft:'14px',fontSize:'13px',fontWeight:600,color:'#64748B'}}>Deal Desk · Minhas mesas</span>
</div>
<div style={{padding:'30px 34px 34px'}}>
<div style={{display:'flex',flexWrap:'wrap',gap:'24px 56px',marginBottom:'28px'}}>
<div><div style={{fontSize:'13px',color:'#64748B',fontWeight:500}}>Saving aprovado</div><div style={{fontSize:'44px',fontWeight:700,letterSpacing:'-.035em',color:'#047857'}}>R$ 184 mil</div></div>
<div><div style={{fontSize:'13px',color:'#64748B',fontWeight:500}}>Em negociação</div><div style={{fontSize:'44px',fontWeight:700,letterSpacing:'-.035em'}}>7 mesas</div></div>
<div><div style={{fontSize:'13px',color:'#64748B',fontWeight:500}}>Aguardando aprovação</div><div style={{fontSize:'44px',fontWeight:700,letterSpacing:'-.035em'}}>3 mesas</div></div>
</div>
<div style={{display:'flex',flexDirection:'column'}}>
<div style={{display:'flex',flexWrap:'wrap',alignItems:'center',gap:'8px 16px',padding:'16px 0',borderTop:'1px solid #E2E8F0'}}><span style={{flex:'1 1 220px',fontSize:'17px',fontWeight:600}}>Chapa de aço 3 mm</span><span style={{fontSize:'15px',color:'#64748B'}}>Saving 9,4%</span><span style={{fontSize:'13px',fontWeight:600,color:'#065F46',background:'#ECFDF5',padding:'5px 12px',borderRadius:'980px'}}>Aprovado</span></div>
<div style={{display:'flex',flexWrap:'wrap',alignItems:'center',gap:'8px 16px',padding:'16px 0',borderTop:'1px solid #E2E8F0'}}><span style={{flex:'1 1 220px',fontSize:'17px',fontWeight:600}}>Frete marítimo Ásia–Santos</span><span style={{fontSize:'15px',color:'#64748B'}}>Saving 5,1%</span><span style={{fontSize:'13px',fontWeight:600,color:'#92400E',background:'#FFFBEB',padding:'5px 12px',borderRadius:'980px'}}>Em aprovação</span></div>
<div style={{display:'flex',flexWrap:'wrap',alignItems:'center',gap:'8px 16px',padding:'16px 0',borderTop:'1px solid #E2E8F0'}}><span style={{flex:'1 1 220px',fontSize:'17px',fontWeight:600}}>Embalagens corrugadas</span><span style={{fontSize:'15px',color:'#64748B'}}>Saving 3,8%</span><span style={{fontSize:'13px',fontWeight:600,color:'#334155',background:'#F1F5F9',padding:'5px 12px',borderRadius:'980px'}}>Em negociação</span></div>
</div>
<p style={{margin:'18px 0 0',fontSize:'12px',color:'#64748B'}}>Exemplo ilustrativo com dados fictícios.</p>
</div>
</div>
</section>

<section style={{maxWidth:'980px',margin:'0 auto',padding:'160px 24px 140px',textAlign:'center'}}>
<h2 style={{margin:'0',fontSize:'64px',lineHeight:1.08,fontWeight:700,letterSpacing:'-.04em'}}>Todo preço tem uma história.<br /><span style={{color:'#059669'}}>Agora você consegue lê-la.</span></h2>
</section>

<section id="modulos" style={{background:'#F1F5F9',padding:'110px 24px 120px'}}>
<div style={{maxWidth:'1120px',margin:'0 auto'}}>
<h2 style={{margin:'0 0 12px',fontSize:'56px',lineHeight:1.07,fontWeight:700,letterSpacing:'-.04em',textAlign:'center'}}>Quatro módulos. Uma decisão melhor.</h2>
<p style={{margin:'0 auto 64px',maxWidth:'640px',fontSize:'21px',lineHeight:1.4,color:'#64748B',textAlign:'center'}}>Do custo real do fornecedor à aprovação final, cada etapa no seu lugar.</p>

<div style={{display:'flex',flexWrap:'wrap',gap:'20px'}}>
<article style={{flex:'1 1 100%',background:'#fff',borderRadius:'28px',padding:'48px 48px 44px',boxSizing:'border-box'}}>
<p style={{margin:'0 0 8px',fontSize:'15px',fontWeight:600,color:'#047857'}}>AI Breakdown</p>
<h3 style={{margin:'0',maxWidth:'620px',fontSize:'44px',lineHeight:1.1,fontWeight:700,letterSpacing:'-.035em'}}>Abra o preço. Veja cada centavo.</h3>
<p style={{margin:'16px 0 36px',maxWidth:'620px',fontSize:'19px',lineHeight:1.45,color:'#64748B'}}>Decomponha o valor do fornecedor em matéria-prima, mão de obra, energia, frete, impostos e margem. Chegue à mesa com a contraproposta pronta.</p>
<div style={{display:'flex',height:'56px',borderRadius:'16px',overflow:'hidden',gap:'3px'}}>
<div style={{flex:52,background:'#064E3B'}}></div><div style={{flex:14,background:'#047857'}}></div><div style={{flex:8,background:'#27AC81'}}></div><div style={{flex:7,background:'#6EE7B7'}}></div><div style={{flex:11,background:'#CBD5E1'}}></div><div style={{flex:8,background:'#F59E0B'}}></div>
</div>
<div style={{display:'flex',flexWrap:'wrap',gap:'10px 28px',marginTop:'20px',fontSize:'14px',color:'#475569'}}>
<span><b style={{color:'#0F172A'}}>52%</b> Matéria-prima</span><span><b style={{color:'#0F172A'}}>14%</b> Mão de obra</span><span><b style={{color:'#0F172A'}}>8%</b> Energia</span><span><b style={{color:'#0F172A'}}>7%</b> Frete</span><span><b style={{color:'#0F172A'}}>11%</b> Impostos</span><span><b style={{color:'#92400E'}}>8%</b> Margem estimada</span>
</div>
<p style={{margin:'14px 0 0',fontSize:'12px',color:'#64748B'}}>Exemplo ilustrativo sobre um preço de R$ 100.</p>
</article>

<article style={{flex:'1 1 480px',background:'#fff',borderRadius:'28px',padding:'44px',boxSizing:'border-box'}}>
<p style={{margin:'0 0 8px',fontSize:'15px',fontWeight:600,color:'#047857'}}>Deal Desk</p>
<h3 style={{margin:'0',fontSize:'36px',lineHeight:1.12,fontWeight:700,letterSpacing:'-.03em'}}>Governança sem burocracia.</h3>
<p style={{margin:'14px 0 32px',fontSize:'17px',lineHeight:1.45,color:'#64748B'}}>Propostas, condições e alçadas de aprovação em um fluxo simples e rastreável.</p>
<div style={{display:'flex',flexWrap:'wrap',gap:'10px',alignItems:'center',fontSize:'14px',fontWeight:600}}>
<span style={{background:'#F1F5F9',padding:'10px 16px',borderRadius:'980px'}}>Negociação</span><span style={{color:'#94A3B8'}} aria-hidden="true">›</span>
<span style={{background:'#F1F5F9',padding:'10px 16px',borderRadius:'980px'}}>Proposta</span><span style={{color:'#94A3B8'}} aria-hidden="true">›</span>
<span style={{background:'#047857',color:'#fff',padding:'10px 16px',borderRadius:'980px'}}>Aprovação</span>
</div>
</article>

<article style={{flex:'1 1 480px',background:'#fff',borderRadius:'28px',padding:'44px',boxSizing:'border-box'}}>
<p style={{margin:'0 0 8px',fontSize:'15px',fontWeight:600,color:'#047857'}}>Pulse</p>
<h3 style={{margin:'0',fontSize:'36px',lineHeight:1.12,fontWeight:700,letterSpacing:'-.03em'}}>O mercado, antes da reunião.</h3>
<p style={{margin:'14px 0 28px',fontSize:'17px',lineHeight:1.45,color:'#64748B'}}>Commodities, câmbio e logística em um radar que explica o impacto nos seus custos.</p>
<div style={{display:'flex',flexDirection:'column'}}>
<div style={{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'12px 0',borderTop:'1px solid #E2E8F0'}}><span style={{fontSize:'16px',fontWeight:600}}>Câmbio</span><svg width="96" height="28" viewBox="0 0 96 28" aria-hidden="true"><polyline points="0,22 16,18 32,20 48,12 64,14 80,6 96,8" fill="none" stroke="#0F172A" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg></div>
<div style={{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'12px 0',borderTop:'1px solid #E2E8F0'}}><span style={{fontSize:'16px',fontWeight:600}}>Aço e metais</span><svg width="96" height="28" viewBox="0 0 96 28" aria-hidden="true"><polyline points="0,8 16,10 32,7 48,14 64,16 80,20 96,22" fill="none" stroke="#27AC81" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"/></svg></div>
<div style={{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'12px 0',borderTop:'1px solid #E2E8F0'}}><span style={{fontSize:'16px',fontWeight:600}}>Frete marítimo</span><svg width="96" height="28" viewBox="0 0 96 28" aria-hidden="true"><polyline points="0,16 16,16 32,12 48,13 64,9 80,11 96,5" fill="none" stroke="#0F172A" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg></div>
</div>
</article>

<article style={{flex:'1 1 100%',background:'#fff',borderRadius:'28px',padding:'44px 48px',boxSizing:'border-box',display:'flex',flexWrap:'wrap',gap:'24px 56px',alignItems:'center',justifyContent:'space-between'}}>
<div style={{flex:'1 1 420px'}}>
<p style={{margin:'0 0 8px',fontSize:'15px',fontWeight:600,color:'#047857'}}>Academy</p>
<h3 style={{margin:'0',fontSize:'36px',lineHeight:1.12,fontWeight:700,letterSpacing:'-.03em'}}>Negocie como quem estudou.</h3>
<p style={{margin:'14px 0 0',fontSize:'17px',lineHeight:1.45,color:'#64748B'}}>Uma curadoria dos grandes livros de negociação, estratégia e lógica para quem faz compras.</p>
</div>
<div style={{display:'flex',gap:'14px'}}>
<div style={{width:'96px',height:'136px',borderRadius:'8px',background:'#064E3B'}}></div><div style={{width:'96px',height:'136px',borderRadius:'8px',background:'#27AC81'}}></div><div style={{width:'96px',height:'136px',borderRadius:'8px',background:'#E2E8F0'}}></div>
</div>
</article>
</div>
</div>
</section>

<section id="como" style={{maxWidth:'1120px',margin:'0 auto',padding:'130px 24px 120px'}}>
<h2 style={{margin:'0 0 64px',fontSize:'56px',lineHeight:1.07,fontWeight:700,letterSpacing:'-.04em',textAlign:'center'}}>Do preço ao saving, em três passos.</h2>
<div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(280px,1fr))',gap:'40px'}}>
<div><div style={{fontSize:'15px',fontWeight:700,color:'#047857'}}>01</div><h3 style={{margin:'10px 0 10px',fontSize:'26px',fontWeight:700,letterSpacing:'-.02em'}}>Abra o preço</h3><p style={{margin:'0',fontSize:'17px',lineHeight:1.5,color:'#64748B'}}>Informe o produto e o valor cobrado. O AI Breakdown mostra do que ele é feito e onde está a gordura.</p></div>
<div><div style={{fontSize:'15px',fontWeight:700,color:'#047857'}}>02</div><h3 style={{margin:'10px 0 10px',fontSize:'26px',fontWeight:700,letterSpacing:'-.02em'}}>Negocie com dados</h3><p style={{margin:'0',fontSize:'17px',lineHeight:1.5,color:'#64748B'}}>Leve o custo-alvo e o contexto do Pulse para a mesa. Registre propostas e contrapropostas no Deal Desk.</p></div>
<div><div style={{fontSize:'15px',fontWeight:700,color:'#047857'}}>03</div><h3 style={{margin:'10px 0 10px',fontSize:'26px',fontWeight:700,letterSpacing:'-.02em'}}>Aprove e comprove</h3><p style={{margin:'0',fontSize:'17px',lineHeight:1.5,color:'#64748B'}}>O saving passa pela alçada certa e fica registrado. A diretoria vê o resultado, não a planilha.</p></div>
</div>
</section>

<section id="planos" style={{background:'#F1F5F9',padding:'120px 24px 130px'}}>
<div style={{maxWidth:'1120px',margin:'0 auto'}}>
<h2 style={{margin:'0 0 12px',fontSize:'56px',lineHeight:1.07,fontWeight:700,letterSpacing:'-.04em',textAlign:'center'}}>Comece grátis. Cresça quando fizer sentido.</h2>
<p style={{margin:'0 auto 60px',maxWidth:'620px',fontSize:'21px',lineHeight:1.4,color:'#64748B',textAlign:'center'}}>Você só paga 20% sobre a economia real comprovada. Sem saving, sem custo.</p>
<div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(300px,1fr))',gap:'20px',alignItems:'stretch'}}>

<div style={{background:'#fff',borderRadius:'28px',padding:'40px',boxSizing:'border-box',display:'flex',flexDirection:'column',gap:'24px',border:'1px solid #E2E8F0'}}>
<div><h3 style={{margin:'0',fontSize:'24px',fontWeight:700}}>Essencial</h3><p style={{margin:'6px 0 0',fontSize:'15px',color:'#64748B'}}>Para conhecer e provar valor.</p></div>
<div style={{fontSize:'44px',fontWeight:700,letterSpacing:'-.035em'}}>Grátis</div>
<ul style={{margin:'0',padding:'0 0 0 18px',fontSize:'15px',lineHeight:1.9,color:'#334155',flex:1}}>
<li>AI Breakdown para decompor preços</li><li>Pulse: radar de mercado</li><li>Academy: curadoria de livros</li><li>Deal Desk com success fee de 20% sobre o saving</li>
</ul>
<a href="/empresa" style={{textAlign:'center',fontSize:'16px',fontWeight:600,padding:'13px',borderRadius:'980px',border:'1.5px solid #047857'}}>Criar conta grátis</a>
</div>

<div style={{background:'#064E3B',color:'#fff',borderRadius:'28px',padding:'40px',boxSizing:'border-box',display:'flex',flexDirection:'column',gap:'24px',boxShadow:'0 24px 60px rgba(6,78,59,.28)'}}>
<div><div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:'12px'}}><h3 style={{margin:'0',fontSize:'24px',fontWeight:700}}>Pro</h3><span style={{fontSize:'12px',fontWeight:700,color:'#064E3B',background:'#A7F3D0',padding:'5px 10px',borderRadius:'980px'}}>Lista de espera</span></div><p style={{margin:'6px 0 0',fontSize:'15px',color:'#A7F3D0'}}>Para o comprador que negocia toda semana. Preço a definir.</p></div>
<div style={{fontSize:'44px',fontWeight:700,letterSpacing:'-.035em'}}>R$ [PREÇO]<span style={{fontSize:'17px',fontWeight:500,color:'#A7F3D0',letterSpacing:'0'}}> /usuário/mês</span></div>
<ul style={{margin:'0',padding:'0 0 0 18px',fontSize:'15px',lineHeight:1.9,color:'#ECFDF5',flex:1}}>
<li>AI Breakdown ilimitado e exportável</li><li>Deal Desk com alçadas de aprovação</li><li>Pulse com análise de impacto nos custos</li><li>Relatório de saving para a diretoria</li>
</ul>
<a href="/empresa" style={{textAlign:'center',fontSize:'16px',fontWeight:600,padding:'13px',borderRadius:'980px',background:'#fff',color:'#064E3B'}}>Entrar na lista de espera</a>
</div>

<div style={{background:'#fff',borderRadius:'28px',padding:'40px',boxSizing:'border-box',display:'flex',flexDirection:'column',gap:'24px',border:'1px solid #E2E8F0'}}>
<div><h3 style={{margin:'0',fontSize:'24px',fontWeight:700}}>Empresa</h3><p style={{margin:'6px 0 0',fontSize:'15px',color:'#64748B'}}>Para times de suprimentos e Closers.</p></div>
<div style={{fontSize:'44px',fontWeight:700,letterSpacing:'-.035em'}}>Sob consulta</div>
<ul style={{margin:'0',padding:'0 0 0 18px',fontSize:'15px',lineHeight:1.9,color:'#334155',flex:1}}>
<li>Tudo do Pro, para o time inteiro</li><li>Módulos Matrix, Risk e Auction</li><li>Closer DeuAcordo: especialistas negociam por você, pagos por % do saving</li><li>Seu time acessa pelo mesmo painel</li><li>Suporte dedicado</li>
</ul>
<a href="/login" style={{textAlign:'center',fontSize:'16px',fontWeight:600,padding:'13px',borderRadius:'980px',border:'1.5px solid #047857'}}>Quero ser um Closer</a>
</div>
</div>
</div>
</section>

<section id="ecossistema" style={{maxWidth:'1120px',margin:'0 auto',padding:'130px 24px 120px',textAlign:'center'}}>
<h2 style={{margin:'0',fontSize:'64px',lineHeight:1.07,fontWeight:700,letterSpacing:'-.04em'}}>Onze módulos.<br /><span style={{color:'#059669'}}>Um só ecossistema.</span></h2>
<p style={{margin:'24px auto 56px',maxWidth:'620px',fontSize:'21px',lineHeight:1.4,color:'#64748B'}}>Comece pelo essencial. Ative novos módulos conforme sua operação cresce.</p>
<div style={{display:'flex',flexWrap:'wrap',justifyContent:'center',gap:'12px'}}>
{MODULES.map((m) => m.on ? (
<span key={m.name} style={{background:'#047857',color:'#fff',fontSize:'17px',fontWeight:600,padding:'14px 26px',borderRadius:'980px'}}>{m.name}</span>
) : (
<span key={m.name} style={{background:'#F1F5F9',color:'#475569',fontSize:'17px',fontWeight:500,padding:'14px 26px',borderRadius:'980px'}}>{m.name} · em breve</span>
))}
</div>
</section>

<section id="comecar" style={{background:'#064E3B',color:'#fff',padding:'120px 24px 130px',textAlign:'center'}}>
<div style={{width:'104px',height:'104px',margin:'0 auto 36px',borderRadius:'28px',background:'#fff',display:'flex',alignItems:'center',justifyContent:'center',boxShadow:'0 20px 50px rgba(0,0,0,.25)'}}><Image src="/logo.png" alt="DeuAcordo" width={76} height={76} style={{objectFit:'contain'}} /></div>
<h2 style={{margin:'0 auto',maxWidth:'860px',fontSize:'64px',lineHeight:1.07,fontWeight:700,letterSpacing:'-.04em'}}>Seu próximo fornecedor já sabe quanto custa. <span style={{color:'#6EE7B7'}}>Agora você também.</span></h2>
<div style={{marginTop:'42px',display:'flex',flexWrap:'wrap',justifyContent:'center',alignItems:'center',gap:'16px 28px'}}>
<a href="/empresa" style={{background:'#fff',color:'#064E3B',fontSize:'19px',fontWeight:600,padding:'15px 30px',borderRadius:'980px'}}>Analise um preço grátis</a>
<a href="#como" style={{color:'#A7F3D0',fontSize:'19px',fontWeight:500}}>Ver como funciona ›</a>
</div>
<p style={{margin:'18px 0 0',fontSize:'14px',color:'#A7F3D0'}}>Sem cartão de crédito. Você só paga sobre o saving.</p>
</section>

<footer style={{maxWidth:'1120px',margin:'0 auto',padding:'36px 24px 48px',display:'flex',flexWrap:'wrap',justifyContent:'space-between',gap:'12px 24px',fontSize:'12px',color:'#64748B'}}>
<span style={{display:'flex',alignItems:'center',gap:'10px'}}><Image src="/logo.png" alt="" width={22} height={22} style={{objectFit:'contain'}} />© 2026 DeuAcordo.com. Todos os direitos reservados.</span>
<span>Procurement-as-a-Service &amp; Strategic Sourcing</span>
</footer>
</div>

    </>
  )
}
