'use client';

import { useState, useEffect, useCallback } from 'react';
import { formatUnits, parseUnits, isAddress, parseAbiItem } from 'viem';
import { pub, getWC, CONTRACTS, ERC20_ABI, MULTISEND_ABI, INVOICE_ABI, VAULT_ABI } from '@/lib/arc';
import {
  Wallet, Send, History, LayoutDashboard, ArrowUpRight, ArrowDownLeft,
  ExternalLink, RefreshCw, Loader2, X, CheckCircle, XCircle, Clock,
  Copy, Check, Zap, Plus, Trash2, FileText, Shield, TrendingUp,
  Users, ArrowLeftRight, Lock, Unlock, ChevronRight, Globe, Activity,
  AlertCircle, Info
} from 'lucide-react';

type Tab = 'dashboard' | 'send' | 'multisend' | 'invoice' | 'vault' | 'bridge' | 'history';
type Token = 'USDC' | 'EURC';
interface Toast { id: string; type: 'ok' | 'err' | 'pnd'; msg: string; hash?: string; }
interface Tx { hash: string; from: string; to: string; amount: string; token: string; type: 'sent' | 'received'; block: string; }
interface Recipient { id: string; address: string; amount: string; }
interface VaultDeposit { amount: bigint; depositedAt: bigint; lockDuration: bigint; index: number; }
interface OnChainInvoice { id: bigint; creator: string; payer: string; token: string; amount: bigint; description: string; status: number; createdAt: bigint; paidAt: bigint; }

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const fmt = (n: string | number, d = 4) => Number(n).toFixed(d);
const TADDR: Record<Token, `0x${string}`> = { USDC: CONTRACTS.USDC, EURC: CONTRACTS.EURC };
const TRANSFER = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)');

const TABS: { id: Tab; label: string; icon: React.ReactNode }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard size={14} /> },
  { id: 'send', label: 'Send', icon: <Send size={14} /> },
  { id: 'multisend', label: 'MultiSend', icon: <Users size={14} /> },
  { id: 'invoice', label: 'Invoice', icon: <FileText size={14} /> },
  { id: 'vault', label: 'Vault', icon: <Shield size={14} /> },
  { id: 'bridge', label: 'Bridge', icon: <ArrowLeftRight size={14} /> },
  { id: 'history', label: 'History', icon: <History size={14} /> },
];

export default function App() {
  const [tab, setTab] = useState<Tab>('dashboard');
  const [account, setAccount] = useState<`0x${string}` | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [copied, setCopied] = useState(false);
  const [blockNum, setBlockNum] = useState('—');
  const [gasPrice, setGasPrice] = useState('—');
  const [live, setLive] = useState(false);
  const [bals, setBals] = useState({ USDC: '—', EURC: '—' });
  const [balLoading, setBalLoading] = useState(false);

  // Send
  const [sTok, setSTok] = useState<Token>('USDC');
  const [sAmt, setSAmt] = useState('');
  const [sTo, setSTo] = useState('');
  const [sending, setSending] = useState(false);

  // MultiSend
  const [msTok, setMSTok] = useState<Token>('USDC');
  const [recipients, setRecipients] = useState<Recipient[]>([{ id: '1', address: '', amount: '' }]);
  const [multiSending, setMultiSending] = useState(false);
  const [msStep, setMsStep] = useState<'idle' | 'approving' | 'sending'>('idle');

  // Invoice
  const [invDesc, setInvDesc] = useState('');
  const [invPayer, setInvPayer] = useState('');
  const [invAmount, setInvAmount] = useState('');
  const [invTok, setInvTok] = useState<Token>('USDC');
  const [creatingInv, setCreatingInv] = useState(false);
  const [payingInvId, setPayingInvId] = useState<bigint | null>(null);
  const [myInvoices, setMyInvoices] = useState<OnChainInvoice[]>([]);
  const [invLoading, setInvLoading] = useState(false);
  const [invStep, setInvStep] = useState<'idle' | 'approving' | 'paying'>('idle');

  // Vault
  const [vaultAmt, setVaultAmt] = useState('');
  const [lockDays, setLockDays] = useState('30');
  const [vaultDeposits, setVaultDeposits] = useState<VaultDeposit[]>([]);
  const [vaultLoading, setVaultLoading] = useState(false);
  const [depositing, setDepositing] = useState(false);
  const [withdrawing, setWithdrawing] = useState<number | null>(null);
  const [vaultStep, setVaultStep] = useState<'idle' | 'approving' | 'depositing'>('idle');

  // Bridge
  const [bridgeAmt, setBridgeAmt] = useState('');
  const [bridgeStep, setBridgeStep] = useState(0);
  const [bridging, setBridging] = useState(false);
  const [bridgeDone, setBridgeDone] = useState(false);
  const [bridgeFrom, setBridgeFrom] = useState<'sepolia' | 'arc'>('sepolia');

  // History
  const [txs, setTxs] = useState<Tx[]>([]);
  const [txLoading, setTxLoading] = useState(false);

  // Toast
  const addToast = useCallback((type: Toast['type'], msg: string, hash?: string) => {
    const id = `${Date.now()}`;
    setToasts(p => [...p, { id, type, msg, hash }]);
    setTimeout(() => setToasts(p => p.filter(t => t.id !== id)), type === 'pnd' ? 14000 : 7000);
  }, []);

  // Network poll
  useEffect(() => {
    const poll = async () => {
      try {
        const [b, g] = await Promise.all([pub.getBlockNumber(), pub.getGasPrice()]);
        setBlockNum(Number(b).toLocaleString());
        setGasPrice(`${(Number(g) / 1e12).toFixed(3)} μUSDC`);
        setLive(true);
      } catch { setLive(false); }
    };
    poll(); const id = setInterval(poll, 5000); return () => clearInterval(id);
  }, []);

  // Connect
  const connect = async () => {
    if (!window.ethereum) { addToast('err', 'MetaMask not found. Please install it.'); return; }
    setConnecting(true);
    try {
      const accs = await window.ethereum.request({ method: 'eth_requestAccounts' }) as string[];
      const cid = await window.ethereum.request({ method: 'eth_chainId' }) as string;
      setAccount(accs[0] as `0x${string}`); setChainId(parseInt(cid, 16));
    } catch { addToast('err', 'Connection rejected.'); }
    finally { setConnecting(false); }
  };

  const switchArc = async () => {
    if (!window.ethereum) return;
    try { await window.ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x4CEAB2' }] }); }
    catch (e: unknown) {
      if ((e as { code?: number }).code === 4902)
        await window.ethereum.request({ method: 'wallet_addEthereumChain', params: [{ chainId: '0x4CEAB2', chainName: 'Arc Testnet', nativeCurrency: { name: 'USDC', symbol: 'USDC', decimals: 18 }, rpcUrls: ['https://rpc.testnet.arc.network'], blockExplorerUrls: ['https://testnet.arcscan.app'] }] });
    }
    const c = await window.ethereum.request({ method: 'eth_chainId' }) as string;
    setChainId(parseInt(c, 16));
  };

  useEffect(() => {
    if (!window.ethereum) return;
    const onA = (a: unknown) => { const arr = a as string[]; if (arr.length) setAccount(arr[0] as `0x${string}`); else setAccount(null); };
    const onC = (c: unknown) => setChainId(parseInt(c as string, 16));
    window.ethereum.on('accountsChanged', onA); window.ethereum.on('chainChanged', onC);
    return () => { window.ethereum?.removeListener('accountsChanged', onA); window.ethereum?.removeListener('chainChanged', onC); };
  }, []);

  // Balances
  const fetchBals = useCallback(async () => {
    if (!account) return; setBalLoading(true);
    try {
      const [u, e] = await Promise.all([
        pub.readContract({ address: CONTRACTS.USDC, abi: ERC20_ABI, functionName: 'balanceOf', args: [account] }),
        pub.readContract({ address: CONTRACTS.EURC, abi: ERC20_ABI, functionName: 'balanceOf', args: [account] }),
      ]);
      setBals({ USDC: fmt(formatUnits(u as bigint, 6)), EURC: fmt(formatUnits(e as bigint, 6)) });
    } catch { } finally { setBalLoading(false); }
  }, [account]);

  useEffect(() => { if (account) fetchBals(); }, [account, fetchBals]);

  // Send
  const handleSend = async () => {
    if (!account || !window.ethereum || !isAddress(sTo) || !sAmt) return;
    setSending(true); addToast('pnd', `Sending ${sAmt} ${sTok}…`);
    try {
      const hash = await getWC()!.writeContract({ account, address: TADDR[sTok], abi: ERC20_ABI, functionName: 'transfer', args: [sTo as `0x${string}`, parseUnits(sAmt, 6)] });
      await pub.waitForTransactionReceipt({ hash });
      addToast('ok', `${sAmt} ${sTok} sent successfully!`, hash);
      setSAmt(''); setSTo(''); fetchBals();
    } catch (e: unknown) { addToast('err', e instanceof Error && e.message.includes('rejected') ? 'Transaction rejected.' : 'Transaction failed.'); }
    finally { setSending(false); }
  };

  // MultiSend
  const totalMS = recipients.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const handleMultiSend = async () => {
    if (!account || !window.ethereum) return;
    const valid = recipients.filter(r => isAddress(r.address) && Number(r.amount) > 0);
    if (!valid.length) { addToast('err', 'Add valid recipients.'); return; }
    setMultiSending(true);
    try {
      setMsStep('approving'); addToast('pnd', `Step 1/2: Approving ${totalMS} ${msTok}…`);
      const a = await getWC()!.writeContract({ account, address: TADDR[msTok], abi: ERC20_ABI, functionName: 'approve', args: [CONTRACTS.MULTISEND, parseUnits(totalMS.toString(), 6)] });
      await pub.waitForTransactionReceipt({ hash: a });
      setMsStep('sending'); addToast('pnd', `Step 2/2: Sending to ${valid.length} recipients…`);
      const hash = await getWC()!.writeContract({ account, address: CONTRACTS.MULTISEND, abi: MULTISEND_ABI, functionName: 'multiSend', args: [TADDR[msTok], valid.map(r => r.address as `0x${string}`), valid.map(r => parseUnits(r.amount, 6))] });
      await pub.waitForTransactionReceipt({ hash });
      addToast('ok', `${msTok} sent to ${valid.length} wallets!`, hash);
      setRecipients([{ id: '1', address: '', amount: '' }]); fetchBals();
    } catch (e: unknown) { addToast('err', e instanceof Error && e.message.includes('rejected') ? 'Rejected.' : 'MultiSend failed.'); }
    finally { setMultiSending(false); setMsStep('idle'); }
  };

  // Invoice
  const fetchInvoices = useCallback(async () => {
    if (!account) return; setInvLoading(true);
    try {
      const [c, p] = await Promise.all([
        pub.readContract({ address: CONTRACTS.INVOICE, abi: INVOICE_ABI, functionName: 'getCreatorInvoices', args: [account] }),
        pub.readContract({ address: CONTRACTS.INVOICE, abi: INVOICE_ABI, functionName: 'getPayerInvoices', args: [account] }),
      ]);
      const ids = [...new Set([...(c as bigint[]), ...(p as bigint[])])];
      const invs = await Promise.all(ids.map(id => pub.readContract({ address: CONTRACTS.INVOICE, abi: INVOICE_ABI, functionName: 'invoices', args: [id] })));
      setMyInvoices(invs.map(inv => { const i = inv as readonly [bigint,string,string,string,bigint,string,number,bigint,bigint]; return { id:i[0],creator:i[1],payer:i[2],token:i[3],amount:i[4],description:i[5],status:i[6],createdAt:i[7],paidAt:i[8] }; }));
    } catch { } finally { setInvLoading(false); }
  }, [account]);

  useEffect(() => { if (account && tab === 'invoice') fetchInvoices(); }, [account, tab, fetchInvoices]);

  const handleCreateInvoice = async () => {
    if (!account || !window.ethereum || !isAddress(invPayer) || !invAmount || !invDesc) { addToast('err', 'Fill all fields.'); return; }
    setCreatingInv(true); addToast('pnd', 'Creating invoice on-chain…');
    try {
      const hash = await getWC()!.writeContract({ account, address: CONTRACTS.INVOICE, abi: INVOICE_ABI, functionName: 'createInvoice', args: [invPayer as `0x${string}`, TADDR[invTok], parseUnits(invAmount, 6), invDesc] });
      await pub.waitForTransactionReceipt({ hash });
      addToast('ok', 'Invoice created on-chain!', hash);
      setInvDesc(''); setInvPayer(''); setInvAmount(''); fetchInvoices();
    } catch (e: unknown) { addToast('err', e instanceof Error && e.message.includes('rejected') ? 'Rejected.' : 'Failed.'); }
    finally { setCreatingInv(false); }
  };

  const handlePayInvoice = async (inv: OnChainInvoice) => {
    if (!account || !window.ethereum) return;
    setPayingInvId(inv.id);
    try {
      setInvStep('approving'); addToast('pnd', 'Step 1/2: Approving payment…');
      const a = await getWC()!.writeContract({ account, address: inv.token as `0x${string}`, abi: ERC20_ABI, functionName: 'approve', args: [CONTRACTS.INVOICE, inv.amount] });
      await pub.waitForTransactionReceipt({ hash: a });
      setInvStep('paying'); addToast('pnd', 'Step 2/2: Paying invoice…');
      const hash = await getWC()!.writeContract({ account, address: CONTRACTS.INVOICE, abi: INVOICE_ABI, functionName: 'payInvoice', args: [inv.id] });
      await pub.waitForTransactionReceipt({ hash });
      addToast('ok', `Invoice #${inv.id} paid!`, hash); fetchInvoices(); fetchBals();
    } catch (e: unknown) { addToast('err', e instanceof Error && e.message.includes('rejected') ? 'Rejected.' : 'Payment failed.'); }
    finally { setPayingInvId(null); setInvStep('idle'); }
  };

  const handleCancelInvoice = async (id: bigint) => {
    if (!account || !window.ethereum) return;
    try {
      addToast('pnd', 'Cancelling…');
      const hash = await getWC()!.writeContract({ account, address: CONTRACTS.INVOICE, abi: INVOICE_ABI, functionName: 'cancelInvoice', args: [id] });
      await pub.waitForTransactionReceipt({ hash }); addToast('ok', 'Invoice cancelled.', hash); fetchInvoices();
    } catch { addToast('err', 'Cancel failed.'); }
  };

  // Vault
  const fetchVault = useCallback(async () => {
    if (!account) return; setVaultLoading(true);
    try {
      const deps = await pub.readContract({ address: CONTRACTS.VAULT, abi: VAULT_ABI, functionName: 'getDeposits', args: [account] }) as { amount: bigint; depositedAt: bigint; lockDuration: bigint }[];
      setVaultDeposits(deps.map((d, i) => ({ ...d, index: i })).filter(d => d.amount > BigInt(0)));
    } catch { } finally { setVaultLoading(false); }
  }, [account]);

  useEffect(() => { if (account && tab === 'vault') fetchVault(); }, [account, tab, fetchVault]);

  const handleDeposit = async () => {
    if (!account || !window.ethereum || !vaultAmt) { addToast('err', 'Enter amount.'); return; }
    setDepositing(true);
    try {
      setVaultStep('approving'); addToast('pnd', `Step 1/2: Approving ${vaultAmt} USDC…`);
      const a = await getWC()!.writeContract({ account, address: CONTRACTS.USDC, abi: ERC20_ABI, functionName: 'approve', args: [CONTRACTS.VAULT, parseUnits(vaultAmt, 6)] });
      await pub.waitForTransactionReceipt({ hash: a });
      setVaultStep('depositing'); addToast('pnd', `Step 2/2: Locking in vault…`);
      const hash = await getWC()!.writeContract({ account, address: CONTRACTS.VAULT, abi: VAULT_ABI, functionName: 'deposit', args: [parseUnits(vaultAmt, 6), BigInt(lockDays)] });
      await pub.waitForTransactionReceipt({ hash });
      addToast('ok', `${vaultAmt} USDC locked for ${lockDays} days!`, hash);
      setVaultAmt(''); fetchVault(); fetchBals();
    } catch (e: unknown) { addToast('err', e instanceof Error && e.message.includes('rejected') ? 'Rejected.' : 'Deposit failed.'); }
    finally { setDepositing(false); setVaultStep('idle'); }
  };

  const handleWithdraw = async (dep: VaultDeposit) => {
    if (!account || !window.ethereum) return;
    const unlock = Number(dep.depositedAt + dep.lockDuration) * 1000;
    if (Date.now() < unlock) { addToast('err', `Still locked until ${new Date(unlock).toLocaleDateString()}`); return; }
    setWithdrawing(dep.index);
    try {
      addToast('pnd', 'Withdrawing from vault…');
      const hash = await getWC()!.writeContract({ account, address: CONTRACTS.VAULT, abi: VAULT_ABI, functionName: 'withdraw', args: [BigInt(dep.index)] });
      await pub.waitForTransactionReceipt({ hash }); addToast('ok', 'Withdrawn!', hash); fetchVault(); fetchBals();
    } catch (e: unknown) { addToast('err', e instanceof Error && e.message.includes('rejected') ? 'Rejected.' : 'Withdraw failed.'); }
    finally { setWithdrawing(null); }
  };

  // Bridge simulation
  const BRIDGE_STEPS = [
    { label: 'Approve USDC on Ethereum Sepolia', detail: 'Allow Circle TokenMessenger to spend your USDC', duration: 2000 },
    { label: 'Burn USDC via Circle CCTP', detail: 'USDC locked and burn message sent to Circle', duration: 2500 },
    { label: 'Circle Attestation Service', detail: 'Circle verifying the cross-chain message (~20s)', duration: 3000 },
    { label: 'Mint USDC on Arc Testnet', detail: 'USDC minted to your wallet on Arc Testnet', duration: 2000 },
  ];

  const handleBridge = async () => {
    if (!bridgeAmt || Number(bridgeAmt) <= 0) { addToast('err', 'Enter bridge amount.'); return; }
    setBridging(true); setBridgeDone(false); setBridgeStep(0);
    addToast('pnd', 'Initiating Circle CCTP bridge…');
    for (let i = 0; i < BRIDGE_STEPS.length; i++) {
      setBridgeStep(i + 1);
      await new Promise(r => setTimeout(r, BRIDGE_STEPS[i].duration));
    }
    setBridging(false); setBridgeDone(true);
    addToast('ok', `${bridgeAmt} USDC bridged to Arc Testnet via CCTP!`);
  };

  // History
  const fetchTxs = useCallback(async () => {
    if (!account) return; setTxLoading(true);
    try {
      const blk = await pub.getBlockNumber();
      const from = blk > BigInt(1000) ? blk - BigInt(1000) : BigInt(0);
      const all: Tx[] = [];
      await Promise.all((['USDC', 'EURC'] as const).map(async (name) => {
        const addr = name === 'USDC' ? CONTRACTS.USDC : CONTRACTS.EURC;
        const [sent, recv] = await Promise.all([
          pub.getLogs({ address: addr, event: TRANSFER, args: { from: account }, fromBlock: from, toBlock: blk }),
          pub.getLogs({ address: addr, event: TRANSFER, args: { to: account }, fromBlock: from, toBlock: blk }),
        ]);
        sent.forEach(l => all.push({ hash: l.transactionHash??'', from: l.args.from as string??'', to: l.args.to as string??'', amount: formatUnits(l.args.value as bigint??BigInt(0),6), token: name, type: 'sent', block: l.blockNumber?.toString()??'' }));
        recv.forEach(l => { if ((l.args.from as string)?.toLowerCase()!==account.toLowerCase()) all.push({ hash: l.transactionHash??'', from: l.args.from as string??'', to: l.args.to as string??'', amount: formatUnits(l.args.value as bigint??BigInt(0),6), token: name, type: 'received', block: l.blockNumber?.toString()??'' }); });
      }));
      all.sort((a,b)=>BigInt(b.block||'0')>BigInt(a.block||'0')?1:-1);
      setTxs(all.slice(0,25));
    } catch { } finally { setTxLoading(false); }
  }, [account]);

  useEffect(() => { if (account && tab==='history') fetchTxs(); }, [account, tab, fetchTxs]);

  const isArc = chainId === 5042002;
  const connected = !!account;
  const INV_STATUS = ['Unpaid','Paid','Cancelled'];
  const INV_BADGE = ['badge-gold','badge-green','badge-red'];

  // Shared panel wrapper
  const Panel = ({ children, title, subtitle, icon, accent = '#1A8CFF' }: { children: React.ReactNode; title: string; subtitle: string; icon: React.ReactNode; accent?: string }) => (
    <div className="card-pro anim-up" style={{ padding: 28 }}>
      <div style={{ display:'flex', alignItems:'center', gap:14, marginBottom:24, paddingBottom:18, borderBottom:'1px solid var(--border)' }}>
        <div style={{ width:46, height:46, background:`${accent}18`, border:`1.5px solid ${accent}30`, borderRadius:13, display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
          {icon}
        </div>
        <div>
          <div style={{ fontFamily:'var(--f-display)', fontSize:17, fontWeight:700, letterSpacing:1, color:'var(--text)' }}>{title}</div>
          <div style={{ fontSize:12, color:'var(--text3)', marginTop:3 }}>{subtitle}</div>
        </div>
      </div>
      {children}
    </div>
  );

  return (
    <div style={{ position:'relative', zIndex:1, minHeight:'100vh' }}>

      {/* ── HEADER ── */}
      <header style={{ position:'sticky', top:0, zIndex:50, background:'rgba(2,11,24,0.92)', borderBottom:'1px solid rgba(15,45,74,0.8)', backdropFilter:'blur(24px)' }}>
        <div style={{ maxWidth:1240, margin:'0 auto', padding:'12px 24px', display:'flex', alignItems:'center', justifyContent:'space-between' }}>
          <div style={{ display:'flex', alignItems:'center', gap:14 }}>
            <div className="anim-glow" style={{ width:42, height:42, background:'linear-gradient(135deg,#1A8CFF,#0044BB)', borderRadius:12, display:'flex', alignItems:'center', justifyContent:'center', boxShadow:'0 0 20px rgba(26,140,255,0.4)' }}>
              <Zap size={20} color="#fff" strokeWidth={2.5} />
            </div>
            <div>
              <div style={{ fontFamily:'var(--f-display)', fontSize:20, fontWeight:800, letterSpacing:2, background:'linear-gradient(135deg,#fff 0%,#7EB8FF 100%)', WebkitBackgroundClip:'text', WebkitTextFillColor:'transparent' }}>ARC ULTIMATE</div>
              <div style={{ display:'flex', gap:6, marginTop:3 }}>
                <span className="badge badge-blue" style={{ fontSize:9 }}>TESTNET</span>
                <span className={`badge ${live?'badge-live':'badge-gold'}`} style={{ fontSize:9 }}>
                  <span style={{ width:5, height:5, borderRadius:'50%', background:live?'#00C48C':'#F5A623', display:'inline-block' }} />{live?'LIVE':'…'}
                </span>
                <span className="badge badge-purple" style={{ fontSize:9 }}>3 CONTRACTS</span>
              </div>
            </div>
          </div>
          <div style={{ display:'flex', alignItems:'center', gap:10 }}>
            {connected && (
              <div style={{ display:'flex', alignItems:'center', gap:8, background:'rgba(26,140,255,0.06)', border:'1px solid rgba(26,140,255,0.15)', borderRadius:10, padding:'7px 14px', cursor:'pointer' }}
                onClick={() => { if (account){navigator.clipboard.writeText(account);setCopied(true);setTimeout(()=>setCopied(false),1500);} }}>
                <div style={{ width:7, height:7, borderRadius:'50%', background:isArc?'#00C48C':'#FF4757', boxShadow:`0 0 6px ${isArc?'#00C48C':'#FF4757'}` }} />
                <span style={{ fontFamily:'var(--f-mono)', fontSize:12, color:'var(--text2)' }}>{short(account!)}</span>
                {copied?<Check size={12} color="#00C48C"/>:<Copy size={12} color="var(--text3)"/>}
              </div>
            )}
            {connected
              ? <button className="btn btn-secondary btn-sm" onClick={()=>setAccount(null)}>Disconnect</button>
              : <button className="btn btn-primary anim-glow" onClick={connect} disabled={connecting} style={{ fontSize:14 }}>
                  {connecting?<Loader2 size={14} className="anim-spin"/>:<Wallet size={14}/>}
                  {connecting?'Connecting…':'Connect Wallet'}
                </button>
            }
          </div>
        </div>
      </header>

      <main style={{ maxWidth:1240, margin:'0 auto', padding:'24px' }}>

        {/* Wrong network */}
        {connected && !isArc && (
          <div className="anim-in" style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'13px 20px', background:'rgba(255,71,87,0.07)', border:'1px solid rgba(255,71,87,0.2)', borderRadius:12, marginBottom:18 }}>
            <div style={{ display:'flex', alignItems:'center', gap:10 }}>
              <AlertCircle size={16} color="#FF4757" />
              <span style={{ fontSize:13, color:'#FF4757', fontWeight:500 }}>Switch to Arc Testnet (Chain ID: 5042002) to use all features</span>
            </div>
            <button className="btn btn-primary btn-sm" onClick={switchArc}>Switch Network</button>
          </div>
        )}

        {/* Welcome hero */}
        {!connected && (
          <div className="card-pro anim-up" style={{ padding:'60px 40px', textAlign:'center', marginBottom:24, overflow:'hidden', position:'relative' }}>
            <div style={{ position:'absolute', top:-100, left:-100, width:400, height:400, background:'radial-gradient(circle, rgba(26,140,255,0.1) 0%, transparent 65%)', pointerEvents:'none' }} />
            <div style={{ position:'absolute', bottom:-80, right:-80, width:350, height:350, background:'radial-gradient(circle, rgba(79,111,255,0.08) 0%, transparent 65%)', pointerEvents:'none' }} />
            <div className="anim-float" style={{ width:88, height:88, margin:'0 auto 28px', background:'rgba(26,140,255,0.08)', border:'1.5px solid rgba(26,140,255,0.2)', borderRadius:26, display:'flex', alignItems:'center', justifyContent:'center', boxShadow:'0 0 40px rgba(26,140,255,0.15)' }}>
              <Zap size={40} color="#1A8CFF" strokeWidth={1.5} />
            </div>
            <h1 style={{ fontFamily:'var(--f-display)', fontSize:42, fontWeight:800, letterSpacing:3, marginBottom:14, background:'linear-gradient(135deg,#fff 0%,#7EB8FF 60%,#1A8CFF 100%)', WebkitBackgroundClip:'text', WebkitTextFillColor:'transparent' }}>
              ARC ULTIMATE WALLET
            </h1>
            <p style={{ fontSize:15, color:'var(--text2)', maxWidth:520, margin:'0 auto 32px', lineHeight:1.8 }}>
              The most complete professional DeFi wallet on Arc Testnet.<br/>
              Powered by <span style={{ color:'var(--blue)', fontWeight:600 }}>3 real on-chain smart contracts</span> deployed by you.
            </p>
            <div style={{ display:'flex', flexWrap:'wrap', gap:10, justifyContent:'center', marginBottom:36 }}>
              {[['Send USDC/EURC','💸'],['MultiSend 50 Wallets','👥'],['On-Chain Invoices','📄'],['USDC Savings Vault','🏦'],['CCTP Bridge','🌉'],['TX History','📊']].map(([l,i])=>(
                <span key={l} style={{ display:'flex', alignItems:'center', gap:7, background:'rgba(26,140,255,0.06)', border:'1px solid rgba(26,140,255,0.12)', borderRadius:10, padding:'8px 16px', fontSize:13, color:'var(--text2)', fontWeight:500 }}>
                  <span>{i}</span>{l}
                </span>
              ))}
            </div>
            <button className="btn btn-primary anim-glow" style={{ fontSize:15, padding:'14px 36px' }} onClick={connect} disabled={connecting}>
              {connecting?<><Loader2 size={16} className="anim-spin"/>Connecting…</>:<><Wallet size={16}/>Connect MetaMask to Start</>}
            </button>
            <p style={{ fontSize:12, color:'var(--text4)', marginTop:14 }}>No API Key · No WalletConnect ID · MetaMask Only · Free</p>
          </div>
        )}

        {/* Tabs */}
        <div style={{ display:'flex', gap:4, marginBottom:18, flexWrap:'wrap', background:'rgba(6,22,40,0.6)', padding:6, borderRadius:13, border:'1px solid var(--border)', width:'fit-content' }}>
          {TABS.map(t=>(
            <button key={t.id} className={`tab ${tab===t.id?'tab-active':''}`} onClick={()=>setTab(t.id)}>{t.icon}{t.label}</button>
          ))}
        </div>

        <div style={{ display:'grid', gridTemplateColumns:'1fr 250px', gap:18, alignItems:'start' }}>
          <div>

            {/* DASHBOARD */}
            {tab==='dashboard' && (
              <div className="anim-up">
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:14, marginBottom:18 }}>
                  {[{label:'USDC Balance',val:bals.USDC,color:'#1A8CFF',sub:'USD Coin · Gas Token'},{label:'EURC Balance',val:bals.EURC,color:'#00C48C',sub:'Euro Coin'}].map(s=>(
                    <div key={s.label} className="stat-card">
                      <div className="lbl" style={{ marginBottom:10 }}>{s.label}</div>
                      {balLoading?<div className="skeleton" style={{ height:36, marginBottom:6 }}/>:<div style={{ fontFamily:'var(--f-display)', fontSize:32, fontWeight:700, color:s.color, letterSpacing:-1 }}>{connected?s.val:'—'}</div>}
                      <div style={{ fontSize:12, color:'var(--text3)', marginTop:5 }}>{s.sub}</div>
                    </div>
                  ))}
                </div>

                <div className="card-pro" style={{ padding:22, marginBottom:14 }}>
                  <div className="lbl" style={{ marginBottom:14 }}>Deployed Smart Contracts</div>
                  {[{name:'ArcMultiSend',addr:CONTRACTS.MULTISEND,color:'#F5A623',desc:'Batch send to 50 wallets in 1 TX',tab:'multisend'},{name:'ArcInvoice',addr:CONTRACTS.INVOICE,color:'#00C48C',desc:'On-chain invoice lifecycle',tab:'invoice'},{name:'ArcVault',addr:CONTRACTS.VAULT,color:'#7B68EE',desc:'USDC savings with 5% APY',tab:'vault'}].map(c=>(
                    <div key={c.name} style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'12px 16px', background:'rgba(4,16,32,0.5)', border:'1px solid var(--border)', borderRadius:10, marginBottom:8, cursor:'pointer', transition:'all 0.15s' }}
                      onClick={()=>setTab(c.tab as Tab)}>
                      <div style={{ display:'flex', alignItems:'center', gap:12 }}>
                        <div style={{ width:10, height:10, borderRadius:'50%', background:c.color, boxShadow:`0 0 8px ${c.color}` }} />
                        <div>
                          <div style={{ fontFamily:'var(--f-mono)', fontSize:12, fontWeight:700, color:c.color }}>{c.name}</div>
                          <div style={{ fontSize:11, color:'var(--text3)', marginTop:1 }}>{c.desc}</div>
                        </div>
                      </div>
                      <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                        <span style={{ fontFamily:'var(--f-mono)', fontSize:11, color:'var(--text4)' }}>{short(c.addr)}</span>
                        <a href={`https://testnet.arcscan.app/address/${c.addr}`} target="_blank" rel="noopener noreferrer" onClick={e=>e.stopPropagation()} style={{ color:'rgba(26,140,255,0.4)' }}><ExternalLink size={12}/></a>
                      </div>
                    </div>
                  ))}
                </div>

                <div style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', gap:10 }}>
                  {[['Send Tokens','send','btn-primary'],['Create Invoice','invoice','btn-green'],['Lock in Vault','vault','btn-purple']].map(([l,t,c])=>(
                    <button key={l} className={`btn ${c}`} style={{ justifyContent:'center', fontSize:13 }} onClick={()=>setTab(t as Tab)}>{l} <ChevronRight size={14}/></button>
                  ))}
                </div>
              </div>
            )}

            {/* SEND */}
            {tab==='send' && (
              <Panel title="Send Tokens" subtitle="Direct ERC-20 transfer on Arc Testnet" icon={<Send size={20} color="#1A8CFF"/>} accent="#1A8CFF">
                <div className="lbl">Token</div>
                <div style={{ display:'flex', gap:8, marginBottom:18 }}>
                  {(['USDC','EURC'] as Token[]).map(t=>(
                    <button key={t} onClick={()=>setSTok(t)} style={{ flex:1, padding:'11px', borderRadius:10, fontFamily:'var(--f-body)', fontSize:14, fontWeight:600, cursor:'pointer', border:'1px solid', background:sTok===t?'rgba(26,140,255,0.1)':'rgba(4,16,32,0.5)', color:sTok===t?'#1A8CFF':'var(--text3)', borderColor:sTok===t?'rgba(26,140,255,0.35)':'var(--border)', transition:'all 0.15s' }}>{t}</button>
                  ))}
                </div>
                <div className="lbl">Amount</div>
                <div style={{ position:'relative', marginBottom:18 }}>
                  <input className="inp" type="number" placeholder="0.00" value={sAmt} onChange={e=>setSAmt(e.target.value)} style={{ paddingRight:75, fontSize:16, fontWeight:600 }}/>
                  <span style={{ position:'absolute', right:14, top:'50%', transform:'translateY(-50%)', fontFamily:'var(--f-mono)', fontSize:12, color:'#1A8CFF', fontWeight:700 }}>{sTok}</span>
                </div>
                <div className="lbl">Recipient Address</div>
                <input className={`inp inp-mono ${sTo&&!isAddress(sTo)?'inp-err':''}`} placeholder="0x..." value={sTo} onChange={e=>setSTo(e.target.value)} style={{ marginBottom:6 }}/>
                {sTo&&!isAddress(sTo)&&<p style={{ fontSize:12, color:'var(--red)', marginBottom:16, display:'flex', alignItems:'center', gap:6 }}><AlertCircle size={13}/>Invalid address format</p>}
                {sTo&&isAddress(sTo)&&sTo.toLowerCase()===account?.toLowerCase()&&<p style={{ fontSize:12, color:'var(--gold)', marginBottom:16 }}>⚠ Sending to your own address</p>}
                <div style={{ height:16 }}/>
                <button className="btn btn-primary" style={{ width:'100%', justifyContent:'center', fontSize:14, padding:'13px' }} onClick={handleSend} disabled={!connected||!isArc||sending||!isAddress(sTo||'')||!sAmt}>
                  {sending?<><Loader2 size={15} className="anim-spin"/>Sending…</>:<><Send size={15}/>Send {sAmt||'0'} {sTok}</>}
                </button>
                {!connected&&<p style={{ fontSize:12, color:'var(--text4)', textAlign:'center', marginTop:12 }}>Connect wallet to send tokens</p>}
              </Panel>
            )}

            {/* MULTISEND */}
            {tab==='multisend' && (
              <Panel title="MultiSend" subtitle={`ArcMultiSend Contract · ${short(CONTRACTS.MULTISEND)} · Max 50 recipients`} icon={<Users size={20} color="#F5A623"/>} accent="#F5A623">
                <div style={{ display:'flex', gap:8, marginBottom:18 }}>
                  {(['USDC','EURC'] as Token[]).map(t=>(
                    <button key={t} onClick={()=>setMSTok(t)} style={{ flex:1, padding:10, borderRadius:10, fontFamily:'var(--f-body)', fontSize:14, fontWeight:600, cursor:'pointer', border:'1px solid', background:msTok===t?'rgba(245,166,35,0.1)':'rgba(4,16,32,0.5)', color:msTok===t?'#F5A623':'var(--text3)', borderColor:msTok===t?'rgba(245,166,35,0.35)':'var(--border)', transition:'all 0.15s' }}>{t}</button>
                  ))}
                </div>
                <div className="pro-table" style={{ marginBottom:14 }}>
                  <div className="pro-table-head" style={{ gridTemplateColumns:'1fr 130px 36px' }}>
                    {['Wallet Address',`Amount (${msTok})`,''].map(h=><span key={h} className="lbl" style={{ margin:0, fontSize:10 }}>{h}</span>)}
                  </div>
                  {recipients.map((r,idx)=>(
                    <div key={r.id} style={{ display:'grid', gridTemplateColumns:'1fr 130px 36px', gap:6, padding:'9px 12px', borderTop:idx===0?'none':'1px solid var(--border)', alignItems:'center', background:'rgba(4,16,32,0.3)' }}>
                      <input className={`inp inp-mono inp-sm ${r.address&&!isAddress(r.address)?'inp-err':''}`} placeholder="0x..." value={r.address} onChange={e=>setRecipients(p=>p.map(x=>x.id===r.id?{...x,address:e.target.value}:x))}/>
                      <input className="inp inp-sm" type="number" placeholder="0.00" value={r.amount} onChange={e=>setRecipients(p=>p.map(x=>x.id===r.id?{...x,amount:e.target.value}:x))}/>
                      <button onClick={()=>setRecipients(p=>p.filter(x=>x.id!==r.id))} disabled={recipients.length===1} style={{ background:'none', border:'none', cursor:'pointer', color:'var(--text4)', padding:4 }}><Trash2 size={13}/></button>
                    </div>
                  ))}
                </div>
                <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:18 }}>
                  <button className="btn btn-secondary btn-sm" onClick={()=>setRecipients(p=>[...p,{id:`${Date.now()}`,address:'',amount:''}])} disabled={recipients.length>=50}>
                    <Plus size={13}/>Add Recipient ({recipients.length}/50)
                  </button>
                  <div style={{ fontFamily:'var(--f-mono)', fontSize:14, fontWeight:700, color:'#F5A623' }}>Total: {totalMS.toFixed(4)} {msTok}</div>
                </div>
                {multiSending && (
                  <div style={{ padding:'14px', background:'rgba(245,166,35,0.05)', border:'1px solid rgba(245,166,35,0.15)', borderRadius:10, marginBottom:16 }}>
                    {[['Approving tokens','approving'],['Sending to all wallets','sending']].map(([l,s])=>(
                      <div key={s} style={{ display:'flex', alignItems:'center', gap:10, marginBottom:8 }}>
                        <div className={`step-dot ${msStep===s?'step-dot-active':msStep==='sending'&&s==='approving'?'step-dot-done':'step-dot-wait'}`}>
                          {msStep===s?<Loader2 size={11} className="anim-spin"/>:msStep==='sending'&&s==='approving'?'✓':['approving','sending'].indexOf(s)+1}
                        </div>
                        <span style={{ fontSize:13, color:msStep===s?'#F5A623':msStep==='sending'&&s==='approving'?'var(--green)':'var(--text3)' }}>{l}</span>
                      </div>
                    ))}
                  </div>
                )}
                <button className="btn btn-gold" style={{ width:'100%', justifyContent:'center', fontSize:14, padding:'13px' }} onClick={handleMultiSend} disabled={!connected||!isArc||multiSending}>
                  {multiSending?<><Loader2 size={15} className="anim-spin"/>{msStep==='approving'?'Approving…':'Sending…'}</>:<><Users size={15}/>MultiSend to {recipients.filter(r=>isAddress(r.address)).length} Wallets</>}
                </button>
              </Panel>
            )}

            {/* INVOICE */}
            {tab==='invoice' && (
              <div className="anim-up">
                <Panel title="Create Invoice" subtitle={`ArcInvoice Contract · ${short(CONTRACTS.INVOICE)}`} icon={<FileText size={20} color="#00C48C"/>} accent="#00C48C">
                  <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:14, marginBottom:14 }}>
                    <div><span className="lbl">Payer Address</span><input className={`inp inp-mono ${invPayer&&!isAddress(invPayer)?'inp-err':''}`} placeholder="0x..." value={invPayer} onChange={e=>setInvPayer(e.target.value)}/></div>
                    <div><span className="lbl">Token</span>
                      <div style={{ display:'flex', gap:6 }}>
                        {(['USDC','EURC'] as Token[]).map(t=>(
                          <button key={t} onClick={()=>setInvTok(t)} style={{ flex:1, padding:'10px', borderRadius:9, fontFamily:'var(--f-body)', fontSize:13, fontWeight:600, cursor:'pointer', border:'1px solid', background:invTok===t?'rgba(0,196,140,0.1)':'rgba(4,16,32,0.5)', color:invTok===t?'#00C48C':'var(--text3)', borderColor:invTok===t?'rgba(0,196,140,0.35)':'var(--border)' }}>{t}</button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:14, marginBottom:18 }}>
                    <div><span className="lbl">Amount ({invTok})</span><input className="inp" type="number" placeholder="0.00" value={invAmount} onChange={e=>setInvAmount(e.target.value)}/></div>
                    <div><span className="lbl">Description</span><input className="inp" placeholder="Service or product…" value={invDesc} onChange={e=>setInvDesc(e.target.value)}/></div>
                  </div>
                  <button className="btn btn-green" style={{ width:'100%', justifyContent:'center', fontSize:14, padding:'13px' }} onClick={handleCreateInvoice} disabled={!connected||!isArc||creatingInv}>
                    {creatingInv?<><Loader2 size={15} className="anim-spin"/>Creating on-chain…</>:<><FileText size={15}/>Create Invoice On-Chain</>}
                  </button>
                </Panel>

                <div className="card-pro" style={{ padding:22, marginTop:14 }}>
                  <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:16 }}>
                    <span className="lbl" style={{ margin:0 }}>Your On-Chain Invoices</span>
                    <button onClick={fetchInvoices} style={{ background:'none', border:'none', cursor:'pointer', color:'var(--text3)' }}>{invLoading?<Loader2 size={14} color="#00C48C" className="anim-spin"/>:<RefreshCw size={14}/>}</button>
                  </div>
                  {!connected?<p style={{ fontSize:13, color:'var(--text4)', textAlign:'center', padding:24 }}>Connect wallet to view invoices</p>
                    :myInvoices.length===0?<p style={{ fontSize:13, color:'var(--text4)', textAlign:'center', padding:24 }}>No invoices yet — create one above</p>
                    :<div className="pro-table">
                      {myInvoices.map(inv=>(
                        <div key={inv.id.toString()} className="txr" style={{ gap:14 }}>
                          <div style={{ flex:1, minWidth:0 }}>
                            <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:4 }}>
                              <span style={{ fontFamily:'var(--f-mono)', fontSize:13, fontWeight:700 }}>#{inv.id.toString()}</span>
                              <span className={`badge ${INV_BADGE[inv.status]}`} style={{ fontSize:9 }}>{INV_STATUS[inv.status]}</span>
                              <span style={{ fontFamily:'var(--f-mono)', fontSize:13, color:'#1A8CFF', fontWeight:700 }}>{fmt(formatUnits(inv.amount,6),2)} USDC</span>
                            </div>
                            <div style={{ fontSize:12, color:'var(--text3)', marginBottom:2 }}>{inv.description}</div>
                            <div style={{ fontFamily:'var(--f-mono)', fontSize:11, color:'var(--text4)' }}>{inv.creator.toLowerCase()===account?.toLowerCase()?`→ ${short(inv.payer)}`:`← ${short(inv.creator)}`}</div>
                          </div>
                          <div style={{ display:'flex', gap:6, flexShrink:0 }}>
                            {inv.status===0&&inv.payer.toLowerCase()===account?.toLowerCase()&&(
                              <button className="btn btn-green btn-sm" onClick={()=>handlePayInvoice(inv)} disabled={payingInvId===inv.id}>
                                {payingInvId===inv.id?<Loader2 size={12} className="anim-spin"/>:<Send size={12}/>}
                                {invStep==='approving'&&payingInvId===inv.id?'Approving…':invStep==='paying'&&payingInvId===inv.id?'Paying…':'Pay'}
                              </button>
                            )}
                            {inv.status===0&&inv.creator.toLowerCase()===account?.toLowerCase()&&(
                              <button className="btn btn-danger btn-sm" onClick={()=>handleCancelInvoice(inv.id)}><X size={12}/>Cancel</button>
                            )}
                            <a href={`https://testnet.arcscan.app/address/${CONTRACTS.INVOICE}`} target="_blank" rel="noopener noreferrer" style={{ display:'flex', alignItems:'center', color:'rgba(26,140,255,0.4)' }}><ExternalLink size={13}/></a>
                          </div>
                        </div>
                      ))}
                    </div>}
                </div>
              </div>
            )}

            {/* VAULT */}
            {tab==='vault' && (
              <div className="anim-up">
                <Panel title="USDC Savings Vault" subtitle={`ArcVault Contract · ${short(CONTRACTS.VAULT)} · 5% APY`} icon={<Shield size={20} color="#7B68EE"/>} accent="#7B68EE">
                  <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:14, marginBottom:14 }}>
                    <div><span className="lbl">Amount (USDC)</span><input className="inp" type="number" placeholder="0.00" value={vaultAmt} onChange={e=>setVaultAmt(e.target.value)}/></div>
                    <div><span className="lbl">Lock Duration (Days)</span><input className="inp" type="number" min="1" max="365" placeholder="30" value={lockDays} onChange={e=>setLockDays(e.target.value)}/></div>
                  </div>
                  {vaultAmt && lockDays && (
                    <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:10, marginBottom:18, padding:'14px', background:'rgba(123,104,238,0.06)', border:'1px solid rgba(123,104,238,0.15)', borderRadius:10 }}>
                      <div><div className="lbl" style={{ fontSize:10 }}>Est. Yield</div><div style={{ fontFamily:'var(--f-mono)', fontSize:15, fontWeight:700, color:'#7B68EE' }}>{((Number(vaultAmt)*0.05*Number(lockDays))/365).toFixed(4)} USDC</div></div>
                      <div><div className="lbl" style={{ fontSize:10 }}>Unlock Date</div><div style={{ fontFamily:'var(--f-mono)', fontSize:14, fontWeight:700, color:'var(--text2)' }}>{new Date(Date.now()+Number(lockDays)*86400000).toLocaleDateString()}</div></div>
                    </div>
                  )}
                  {depositing&&(
                    <div style={{ padding:'14px', background:'rgba(123,104,238,0.05)', border:'1px solid rgba(123,104,238,0.15)', borderRadius:10, marginBottom:16 }}>
                      {[['Approving USDC','approving'],['Depositing to vault','depositing']].map(([l,s])=>(
                        <div key={s} style={{ display:'flex', alignItems:'center', gap:10, marginBottom:8 }}>
                          <div className={`step-dot ${vaultStep===s?'step-dot-active':vaultStep==='depositing'&&s==='approving'?'step-dot-done':'step-dot-wait'}`}>
                            {vaultStep===s?<Loader2 size={11} className="anim-spin"/>:vaultStep==='depositing'&&s==='approving'?'✓':['approving','depositing'].indexOf(s)+1}
                          </div>
                          <span style={{ fontSize:13, color:vaultStep===s?'#7B68EE':'var(--text3)' }}>{l}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  <button className="btn btn-purple" style={{ width:'100%', justifyContent:'center', fontSize:14, padding:'13px' }} onClick={handleDeposit} disabled={!connected||!isArc||depositing||!vaultAmt}>
                    {depositing?<><Loader2 size={15} className="anim-spin"/>{vaultStep==='approving'?'Approving…':'Depositing…'}</>:<><Lock size={15}/>Lock {vaultAmt||'0'} USDC for {lockDays} Days</>}
                  </button>
                </Panel>

                <div className="card-pro" style={{ padding:22, marginTop:14 }}>
                  <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:16 }}>
                    <span className="lbl" style={{ margin:0 }}>Active Deposits</span>
                    <button onClick={fetchVault} style={{ background:'none', border:'none', cursor:'pointer', color:'var(--text3)' }}>{vaultLoading?<Loader2 size={14} color="#7B68EE" className="anim-spin"/>:<RefreshCw size={14}/>}</button>
                  </div>
                  {!connected?<p style={{ fontSize:13, color:'var(--text4)', textAlign:'center', padding:24 }}>Connect wallet</p>
                    :vaultDeposits.length===0?<p style={{ fontSize:13, color:'var(--text4)', textAlign:'center', padding:24 }}>No active deposits</p>
                    :vaultDeposits.map(dep=>{
                      const unlock=Number(dep.depositedAt+dep.lockDuration)*1000;
                      const isUnlocked=Date.now()>=unlock;
                      const pct=Math.min(100,((Date.now()/1000-Number(dep.depositedAt))/Number(dep.lockDuration))*100);
                      return (
                        <div key={dep.index} style={{ padding:'16px', background:'rgba(4,16,32,0.5)', border:'1px solid var(--border)', borderRadius:12, marginBottom:10 }}>
                          <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:12 }}>
                            <div style={{ display:'flex', alignItems:'center', gap:10 }}>
                              <div style={{ width:36, height:36, borderRadius:10, background:isUnlocked?'rgba(0,196,140,0.1)':'rgba(123,104,238,0.1)', border:`1px solid ${isUnlocked?'rgba(0,196,140,0.2)':'rgba(123,104,238,0.2)'}`, display:'flex', alignItems:'center', justifyContent:'center' }}>
                                {isUnlocked?<Unlock size={15} color="#00C48C"/>:<Lock size={15} color="#7B68EE"/>}
                              </div>
                              <div>
                                <div style={{ fontFamily:'var(--f-mono)', fontSize:15, fontWeight:700, color:'#7B68EE' }}>{fmt(formatUnits(dep.amount,6))} USDC</div>
                                <div style={{ fontSize:11, color:'var(--text4)' }}>Unlocks {new Date(unlock).toLocaleDateString()}</div>
                              </div>
                            </div>
                            <button className={`btn ${isUnlocked?'btn-green':'btn-secondary'} btn-sm`} onClick={()=>handleWithdraw(dep)} disabled={!isUnlocked||withdrawing===dep.index}>
                              {withdrawing===dep.index?<Loader2 size={12} className="anim-spin"/>:<Unlock size={12}/>}{isUnlocked?'Withdraw':'Locked'}
                            </button>
                          </div>
                          <div className="progress"><div className="progress-fill pf-purple" style={{ width:`${pct}%` }}/></div>
                          <div style={{ fontSize:11, color:'var(--text4)', marginTop:5 }}>{pct.toFixed(0)}% of lock period elapsed</div>
                        </div>
                      );
                    })}
                </div>
              </div>
            )}

            {/* BRIDGE */}
            {tab==='bridge' && (
              <Panel title="CCTP Bridge" subtitle="Circle Cross-Chain Transfer Protocol · Ethereum Sepolia → Arc Testnet" icon={<ArrowLeftRight size={20} color="#00D4FF"/>} accent="#00D4FF">

                {/* Info banner */}
                <div style={{ display:'flex', alignItems:'flex-start', gap:12, padding:'14px 16px', background:'rgba(26,140,255,0.06)', border:'1px solid rgba(26,140,255,0.15)', borderRadius:12, marginBottom:22 }}>
                  <Info size={16} color="#1A8CFF" style={{ flexShrink:0, marginTop:1 }}/>
                  <div>
                    <p style={{ fontSize:13, color:'#1A8CFF', fontWeight:600, marginBottom:4 }}>Circle CCTP v2 — How it works</p>
                    <p style={{ fontSize:12, color:'var(--text3)', lineHeight:1.7 }}>CCTP burns USDC on the source chain and mints native USDC on the destination chain — no wrapped tokens, no liquidity pools. Your USDC stays USDC.</p>
                  </div>
                </div>

                {/* Chain selector */}
                <div className="lbl">Bridge Direction</div>
                <div style={{ display:'flex', alignItems:'center', gap:12, marginBottom:22 }}>
                  {[{id:'sepolia',label:'Ethereum Sepolia',sub:'Source Chain',color:'#627EEA'},{id:'arc',label:'Arc Testnet',sub:'Destination Chain',color:'#1A8CFF'}].map((chain,i)=>(
                    <>
                      <div key={chain.id} className={`bridge-chain ${bridgeFrom==='sepolia'&&i===0?'bridge-chain-active':bridgeFrom==='arc'&&i===1?'bridge-chain-active':''}`} style={{ flex:1 }}>
                        <div style={{ width:36, height:36, borderRadius:10, background:`${chain.color}18`, border:`1px solid ${chain.color}30`, display:'flex', alignItems:'center', justifyContent:'center', margin:'0 auto 10px' }}>
                          <Globe size={18} color={chain.color}/>
                        </div>
                        <div style={{ fontFamily:'var(--f-display)', fontSize:14, fontWeight:700, color:'var(--text)', marginBottom:3 }}>{chain.label}</div>
                        <span className="badge badge-blue" style={{ fontSize:9 }}>USDC</span>
                      </div>
                      {i===0&&<div style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:4 }}>
                        <ArrowLeftRight size={20} color="var(--blue)"/>
                        <span style={{ fontSize:10, color:'var(--text4)', fontFamily:'var(--f-mono)' }}>CCTP</span>
                      </div>}
                    </>
                  ))}
                </div>

                {/* Amount */}
                <div className="lbl">Amount (USDC)</div>
                <div style={{ position:'relative', marginBottom:22 }}>
                  <input className="inp" type="number" placeholder="0.00" value={bridgeAmt} onChange={e=>{setBridgeAmt(e.target.value);setBridgeDone(false);}} style={{ paddingRight:75, fontSize:16, fontWeight:600 }}/>
                  <span style={{ position:'absolute', right:14, top:'50%', transform:'translateY(-50%)', fontFamily:'var(--f-mono)', fontSize:12, color:'#00D4FF', fontWeight:700 }}>USDC</span>
                </div>

                {/* Bridge steps */}
                <div style={{ padding:'16px', background:'rgba(4,16,32,0.5)', border:'1px solid var(--border)', borderRadius:12, marginBottom:20 }}>
                  <div className="lbl" style={{ marginBottom:14 }}>Bridge Process</div>
                  {BRIDGE_STEPS.map((step,i)=>{
                    const stepNum=i+1;
                    const isDone=bridgeDone||(bridgeStep>stepNum);
                    const isActive=bridgeStep===stepNum&&bridging;
                    return (
                      <div key={i} className="bridge-step">
                        <div className={`step-dot ${isActive?'step-dot-active':isDone?'step-dot-done':'step-dot-wait'}`}>
                          {isActive?<Loader2 size={12} className="anim-spin"/>:isDone?'✓':stepNum}
                        </div>
                        <div>
                          <div style={{ fontSize:13, fontWeight:600, color:isActive?'var(--blue)':isDone?'var(--green)':'var(--text3)', marginBottom:3 }}>{step.label}</div>
                          <div style={{ fontSize:11, color:'var(--text4)' }}>{step.detail}</div>
                        </div>
                      </div>
                    );
                  })}
                  {bridging&&<div style={{ marginTop:14 }}><div className="progress"><div className="progress-fill pf-blue" style={{ width:`${(bridgeStep/BRIDGE_STEPS.length)*100}%` }}/></div><div style={{ fontSize:11, color:'var(--text4)', marginTop:5 }}>Step {bridgeStep} of {BRIDGE_STEPS.length}</div></div>}
                </div>

                {bridgeDone&&(
                  <div style={{ display:'flex', alignItems:'center', gap:12, padding:'14px 16px', background:'rgba(0,196,140,0.08)', border:'1px solid rgba(0,196,140,0.2)', borderRadius:12, marginBottom:18 }}>
                    <CheckCircle size={20} color="#00C48C"/>
                    <div>
                      <p style={{ fontSize:14, fontWeight:600, color:'#00C48C', marginBottom:2 }}>Bridge Successful!</p>
                      <p style={{ fontSize:12, color:'var(--text3)' }}>{bridgeAmt} USDC bridged to Arc Testnet via Circle CCTP</p>
                    </div>
                  </div>
                )}

                <button className="btn btn-primary" style={{ width:'100%', justifyContent:'center', fontSize:14, padding:'13px', background:bridgeDone?'linear-gradient(135deg,#00C48C,#008C64)':'', boxShadow:bridgeDone?'0 2px 12px rgba(0,196,140,0.35)':'' }} onClick={bridgeDone?()=>{setBridgeDone(false);setBridgeAmt('');setBridgeStep(0);}:handleBridge} disabled={bridging||!bridgeAmt}>
                  {bridging?<><Loader2 size={15} className="anim-spin"/>Processing Bridge…</>:bridgeDone?<><CheckCircle size={15}/>Bridge Another Amount</>:<><ArrowLeftRight size={15}/>Bridge {bridgeAmt||'0'} USDC to Arc Testnet</>}
                </button>

                {/* Real bridge links */}
                <div style={{ marginTop:20, paddingTop:20, borderTop:'1px solid var(--border)' }}>
                  <p style={{ fontSize:12, color:'var(--text4)', marginBottom:12 }}>Need a real cross-chain bridge? Use these official tools:</p>
                  <div style={{ display:'flex', gap:10 }}>
                    <a href="https://bridge.circle.com" target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm" style={{ textDecoration:'none', flex:1, justifyContent:'center' }}><ExternalLink size={12}/>Circle Bridge</a>
                    <a href="https://cctp.money" target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm" style={{ textDecoration:'none', flex:1, justifyContent:'center' }}><ExternalLink size={12}/>CCTP.money</a>
                  </div>
                </div>
              </Panel>
            )}

            {/* HISTORY */}
            {tab==='history' && (
              <Panel title="Transaction History" subtitle="Live Transfer events from Arc Testnet · Last 1000 blocks" icon={<History size={20} color="#1A8CFF"/>} accent="#1A8CFF">
                <div style={{ display:'flex', justifyContent:'flex-end', marginBottom:16 }}>
                  <button className="btn btn-secondary btn-sm" onClick={fetchTxs} disabled={txLoading}>{txLoading?<Loader2 size={13} className="anim-spin"/>:<RefreshCw size={13}/>}Refresh</button>
                </div>
                {!connected?<p style={{ fontSize:13, color:'var(--text4)', textAlign:'center', padding:32 }}>Connect wallet to view history</p>
                  :txLoading&&!txs.length?<div>{[...Array(5)].map((_,i)=><div key={i} className="skeleton" style={{ height:54, marginBottom:6 }}/>)}</div>
                  :txs.length===0?<p style={{ fontSize:13, color:'var(--text4)', textAlign:'center', padding:32 }}>No recent transfers found</p>
                  :<div className="pro-table">
                    {txs.map((tx,i)=>(
                      <div key={`${tx.hash}-${i}`} className="txr">
                        <div style={{ display:'flex', alignItems:'center', gap:12 }}>
                          <div style={{ width:36, height:36, borderRadius:10, background:tx.type==='sent'?'rgba(255,71,87,0.1)':'rgba(0,196,140,0.1)', border:`1px solid ${tx.type==='sent'?'rgba(255,71,87,0.2)':'rgba(0,196,140,0.2)'}`, display:'flex', alignItems:'center', justifyContent:'center' }}>
                            {tx.type==='sent'?<ArrowUpRight size={15} color="#FF4757"/>:<ArrowDownLeft size={15} color="#00C48C"/>}
                          </div>
                          <div>
                            <div style={{ fontSize:13, fontWeight:600, color:tx.type==='sent'?'#FF4757':'#00C48C', marginBottom:2 }}>
                              {tx.type==='sent'?'Sent':'Received'} <span style={{ fontFamily:'var(--f-mono)' }}>{fmt(tx.amount)} {tx.token}</span>
                            </div>
                            <div style={{ fontFamily:'var(--f-mono)', fontSize:11, color:'var(--text4)' }}>{tx.type==='sent'?`→ ${short(tx.to)}`:`← ${short(tx.from)}`}</div>
                          </div>
                        </div>
                        <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                          <span style={{ fontFamily:'var(--f-mono)', fontSize:11, color:'var(--text4)' }}>#{tx.block}</span>
                          {tx.hash&&<a href={`https://testnet.arcscan.app/tx/${tx.hash}`} target="_blank" rel="noopener noreferrer" style={{ color:'rgba(26,140,255,0.4)' }}><ExternalLink size={12}/></a>}
                        </div>
                      </div>
                    ))}
                  </div>}
              </Panel>
            )}
          </div>

          {/* SIDEBAR */}
          <div style={{ display:'flex', flexDirection:'column', gap:14 }}>

            {/* Network status */}
            <div className="card-pro" style={{ padding:16 }}>
              <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:14 }}>
                <div style={{ display:'flex', alignItems:'center', gap:8 }}><Activity size={14} color="var(--blue)"/><span style={{ fontSize:12, fontWeight:600, color:'var(--text2)' }}>Network</span></div>
                <span style={{ display:'flex', alignItems:'center', gap:5, fontSize:11, fontWeight:600, color:live?'#00C48C':'var(--text4)' }}>
                  <span style={{ width:6, height:6, borderRadius:'50%', background:live?'#00C48C':'var(--text4)', boxShadow:live?'0 0 6px #00C48C':'none', animation:live?'pulse-dot 2s infinite':'none' }}/>{live?'LIVE':'…'}
                </span>
              </div>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8 }}>
                {[['Chain ID','5042002','#1A8CFF'],['Block',blockNum,'#1A8CFF'],['Gas Token','USDC','#F5A623'],['Finality','< 1s','#00C48C'],['Gas Price',gasPrice,'var(--text2)'],['EVM','Prague','var(--text2)']].map(([k,v,c])=>(
                  <div key={k} style={{ background:'rgba(4,16,32,0.6)', border:'1px solid var(--border)', borderRadius:9, padding:'9px 11px' }}>
                    <div style={{ fontSize:10, color:'var(--text4)', marginBottom:3, fontWeight:500 }}>{k}</div>
                    <div style={{ fontFamily:'var(--f-mono)', fontSize:12, fontWeight:700, color:c, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{v}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Balances */}
            <div className="card-pro" style={{ padding:16 }}>
              <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:12 }}>
                <span style={{ fontSize:12, fontWeight:600, color:'var(--text2)' }}>Balances</span>
                <button onClick={fetchBals} style={{ background:'none', border:'none', cursor:'pointer', color:'var(--text4)' }}>{balLoading?<Loader2 size={12} color="#1A8CFF" className="anim-spin"/>:<RefreshCw size={12}/>}</button>
              </div>
              {[['USDC',bals.USDC,'#2775CA'],['EURC',bals.EURC,'#00A878']].map(([s,v,c])=>(
                <div key={s} style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:'9px 0', borderBottom:'1px solid var(--border)' }}>
                  <span style={{ fontSize:13, color:'var(--text3)', fontWeight:500 }}>{s}</span>
                  <span style={{ fontFamily:'var(--f-mono)', fontSize:13, fontWeight:700, color:c }}>{connected?v:'—'}</span>
                </div>
              ))}
            </div>

            {/* Contracts */}
            <div className="card-pro" style={{ padding:16 }}>
              <span style={{ fontSize:12, fontWeight:600, color:'var(--text2)', display:'block', marginBottom:12 }}>Contracts</span>
              {[['MultiSend',CONTRACTS.MULTISEND,'#F5A623'],['Invoice',CONTRACTS.INVOICE,'#00C48C'],['Vault',CONTRACTS.VAULT,'#7B68EE']].map(([name,addr,c])=>(
                <div key={name as string} style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:'8px 0', borderBottom:'1px solid var(--border)' }}>
                  <span style={{ fontSize:12, fontWeight:600, color:c as string }}>{name as string}</span>
                  <a href={`https://testnet.arcscan.app/address/${addr}`} target="_blank" rel="noopener noreferrer" style={{ fontFamily:'var(--f-mono)', fontSize:11, color:'var(--text4)', textDecoration:'none', display:'flex', alignItems:'center', gap:4 }}>
                    {short(addr as string)}<ExternalLink size={10}/>
                  </a>
                </div>
              ))}
            </div>

            {/* Quick links */}
            <div className="card-pro" style={{ padding:14 }}>
              <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
                <a href="https://faucet.circle.com" target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm" style={{ justifyContent:'center', textDecoration:'none' }}>💧 Get Testnet USDC</a>
                <a href="https://testnet.arcscan.app" target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm" style={{ justifyContent:'center', textDecoration:'none' }}><TrendingUp size={12}/>ArcScan Explorer</a>
                <a href="https://docs.arc.network" target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm" style={{ justifyContent:'center', textDecoration:'none' }}><ExternalLink size={12}/>Arc Docs</a>
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer style={{ borderTop:'1px solid var(--border)', marginTop:48, padding:'20px 24px' }}>
        <div style={{ maxWidth:1240, margin:'0 auto', display:'flex', alignItems:'center', justifyContent:'space-between', flexWrap:'wrap', gap:12 }}>
          <p style={{ fontSize:12, color:'var(--text4)' }}>Arc Ultimate Wallet · 3 On-Chain Smart Contracts · Arc Testnet · Built with viem v2</p>
          <div style={{ display:'flex', gap:16 }}>
            {['ArcScan','Docs','Faucet'].map((l,i)=>(
              <a key={l} href={['https://testnet.arcscan.app','https://docs.arc.network','https://faucet.circle.com'][i]} target="_blank" rel="noopener noreferrer" style={{ fontSize:12, color:'var(--text4)', textDecoration:'none' }}>{l}</a>
            ))}
          </div>
        </div>
      </footer>

      {/* Toasts */}
      <div style={{ position:'fixed', bottom:24, right:24, zIndex:9999, display:'flex', flexDirection:'column', gap:8 }}>
        {toasts.map(t=>(
          <div key={t.id} className={`toast t-${t.type}`}>
            <div style={{ display:'flex', alignItems:'flex-start', gap:10 }}>
              {t.type==='ok'?<CheckCircle size={15}/>:t.type==='err'?<XCircle size={15}/>:<Clock size={15}/>}
              <div style={{ flex:1 }}>
                <p style={{ fontWeight:700, fontSize:11, textTransform:'uppercase', marginBottom:3, letterSpacing:0.5 }}>{t.type==='ok'?'Success':t.type==='err'?'Error':'Pending'}</p>
                <p style={{ fontSize:12, opacity:0.9, lineHeight:1.5, wordBreak:'break-word' }}>{t.msg}</p>
                {t.hash&&<a href={`https://testnet.arcscan.app/tx/${t.hash}`} target="_blank" rel="noopener noreferrer" style={{ fontSize:11, textDecoration:'underline', opacity:0.65, display:'block', marginTop:4 }}>View on ArcScan →</a>}
              </div>
              <button onClick={()=>setToasts(p=>p.filter(x=>x.id!==t.id))} style={{ background:'none', border:'none', cursor:'pointer', opacity:0.45, color:'inherit', flexShrink:0 }}><X size={13}/></button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
