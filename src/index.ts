import "dotenv/config";
import { TradeService } from "./database/trade-service";
import { initDatabase } from "./database/schema";
import { ContractStatus, TicksStreamResponse } from "@deriv/api-types";
import { TelegramManager } from "./telegram";
import apiManager from "./ws";
import { DERIV_TOKEN } from "./utils/constants";
import { schedule } from "node-cron";
import { MoneyManager } from "./money-management/moneyManager";
import { HarmonicPattern, TCandle } from "./detectors/Harmonic";

type TSymbol = (typeof symbols)[number];
type TContractType = (typeof contractTypes)[number];

const harmonicDetector = new HarmonicPattern({
  lookbackPeriod: 50,
  minConfidence: 50,
  tolerance: 0.4,
  minSwingStrength: 0.00001
});

const symbols = ["R_10"] as const;
const contractTypes = ["CALL", "PUT"] as const;
let currentContractType: TContractType | undefined = undefined;

const CONTRACT_SECONDS = 2;
let CONTRACT_TICKS = 10;
let backTestLoaded = false;

const tradeConfig = {
  entryDigit: 0,
  ticksCount: 0, 
}

let isAuthorized = false;
let isTrading = false;
let waitingVirtualLoss = false;
let consecutiveWins = 0;
let consecutiveLosses = 0;
let lastContractId: number | undefined = undefined;
let lastContractIntervalId: NodeJS.Timeout | null = null;
let pingIntervalId: NodeJS.Timeout | null = null;

let subscriptions: {
  ticks?: any;
  contracts?: any;
} = {};

// Adicionar um array para controlar todas as subscrições ativas
let activeSubscriptions: any[] = [];

const moneyManager = new MoneyManager({
  type: "fixed",
  initialBalance: 100,
  initialStake: 1,
  profitPercent: 90,
  winsBeforeMartingale: 0,
  targetProfit: 10,
}, 100);


// Inicializar o banco de dados
const database = initDatabase();
const tradeService = new TradeService(database);
const telegramManager = new TelegramManager(tradeService);

moneyManager.setOnTargetReached((profit, balance) => {
  const message = 
    `🎯 Sessão finalizada!\n` +
    `💰 Lucro: $${profit.toFixed(2)}\n` +
    `💵 Saldo: $${balance.toFixed(2)}\n` +
    `✨ Nova sessão será iniciada em breve...`;

  setTimeout(async () => {
    telegramManager.sendMessage(message);
    await stopBot();
    telegramManager.setBotRunning(false);
  }, 1000);
});

// every minute
const task = schedule('* * * * *', async () => {
  updateActivityTimestamp(); 
  if(isTrading) return;

  if (!telegramManager.isRunningBot()) {
    await startBot();
    telegramManager.setBotRunning(true);
  }

  const data = await loadData("R_10");
  if(!data.length) return;
  
  const patterns = harmonicDetector.detectAllPatternsRealTime(data);
  const lastPattern = patterns[patterns.length - 1];
  if(lastPattern) {
    const completionTime = data[lastPattern.indices.D].time;
    const lastTime = data[data.length - 1].time;
    const completionTimeFormatted = new Date(completionTime*1000).toLocaleString();
    const lastCandleTimeFormatted = new Date(lastTime*1000).toLocaleString();

    if(lastCandleTimeFormatted > completionTimeFormatted) return;

    const contractTypeToUse = lastPattern.direction === "bullish" ? "CALL" : "PUT";
    const amount = moneyManager.calculateNextStake();

    telegramManager.sendMessage(
      `🎯 Sinal identificado!\n` +
      `💰 Valor da entrada: $${amount.toFixed(2)}\n` +
      `🏁 Tipo de contrato: ${contractTypeToUse}\n` +
      `🛑 Padrão: ${lastPattern.type}\n` +
      `🔄 Direção: ${lastPattern.direction}\n` +
      `💡 Confiança: ${lastPattern.confidence}\n`
    );

    apiManager.augmentedSend("buy", {
      buy: "1",
      price: 100,
      parameters: {
        symbol: "R_10",
        currency: "USD",
        basis: "stake",
        duration: 2,
        duration_unit: "m",
        amount: Number(amount.toFixed(2)),
        contract_type: contractTypeToUse,
      },
    }).then(async (data) => {
      const contractId = data.buy?.contract_id;
      lastContractId = contractId;
      createTradeTimeout();
    }).catch((error) => {
      console.error('Erro ao abrir contrato:', error);
      clearTradeTimeout();
      isTrading = false;
    });
 
    isTrading = true;
  }
}, {
  scheduled: false,
  timezone: "America/Sao_Paulo"
});

async function loadData(symbol: TSymbol): Promise<TCandle[]> {
  const data = await apiManager.augmentedSend("ticks_history", {
    ticks_history: symbol,
    end: "latest",
    count: 50 as unknown as undefined,
    granularity: 60,
    adjust_start_time: 1,
    style: "candles"
  });

  if(!data.candles) return [];

  return data.candles.map((candle) => ({
    open: candle.open ?? 0,
    high: candle.high ?? 0,
    low: candle.low ?? 0,
    close: candle.close ?? 0,
    time: candle.epoch ?? 0
  }));
}

const ticksMap = new Map<TSymbol, number[]>([]);

function createTradeTimeout() {
  lastContractIntervalId = setInterval(() => {
    if(lastContractId) {
      getLastTradeResult(lastContractId);
    }
  }, (60 * 1000) * 10);
}

function clearTradeTimeout() {
  if(lastContractIntervalId) {
    clearInterval(lastContractIntervalId);
    lastContractIntervalId = null;
  }
}

function handleTradeResult({
  profit,
  stake,
  status
}: {
  profit: number;
  stake: number;
  status: ContractStatus;
}) {

  if(status === "open") return;
  updateActivityTimestamp();
  const isWin = status === "won";
  
  // Calcular novo saldo baseado no resultado
  const currentBalance = moneyManager.getCurrentBalance();
  let newBalance = currentBalance;

  isTrading = false;
  lastContractId = undefined;
  waitingVirtualLoss = false;
  
  if (isWin) {
    newBalance = currentBalance + profit;
    consecutiveWins++;
    consecutiveLosses = 0;
  } else {
    newBalance = currentBalance - stake;
    consecutiveWins = 0;
    consecutiveLosses++;
  }
  
  moneyManager.updateLastTrade(isWin);

  telegramManager.updateTradeResult(isWin, moneyManager.getCurrentBalance());

  const resultMessage = isWin ? "✅ Trade ganho!" : "❌ Trade perdido!";
  telegramManager.sendMessage(
    `${resultMessage}\n` +
    `💰 ${isWin ? 'Lucro' : 'Prejuízo'}: $${isWin ? profit : stake}\n` +
    `💵 Saldo: $${moneyManager.getCurrentBalance().toFixed(2)}`
  );  

  // Salvar trade no banco
  tradeService.saveTrade({
    isWin,
    stake,
    profit: isWin ? profit : -stake,
    balanceAfter: newBalance
  }).catch(err => console.error('Erro ao salvar trade:', err));

  clearTradeTimeout();


}

async function getLastTradeResult(contractId: number | undefined) {
  if(!contractId) return;

  try {
    const data = await apiManager.augmentedSend('proposal_open_contract', { contract_id: contractId })
    const contract = data.proposal_open_contract;
    const profit = contract?.profit ?? 0;
    const stake = contract?.buy_price ?? 0;
    const status = contract?.status;
    handleTradeResult({
      profit,
      stake,
      status: status ?? "open"
    });    
  } catch (error) {
    console.error('Erro ao obter resultado do trade:', error);
    clearTradeTimeout();
    isTrading = false;
  }
}

const checkStakeAndBalance = (stake: number) => {
  if (stake < 0.35) {
    telegramManager.sendMessage(
      "🚨 *ALERTA CRÍTICO*\n\n" +
        "❌ Bot finalizado automaticamente!\n" +
        "💰 Saldo ou stake chegou a zero\n" +
        `💵 stake: $${stake}\n` +
        `💵 Saldo final: $${moneyManager.getCurrentBalance().toFixed(2)}`
    );
    stopBot();
    telegramManager.setBotRunning(false);
    return false;
  }
  return true;
};

const clearSubscriptions = async () => {
  try {
    // Limpar todas as subscrições ativas
    for (const subscription of activeSubscriptions) {
      if (subscription) {
        try {
          subscription.unsubscribe();
        } catch (error) {
          console.error("Erro ao limpar subscrição:", error);
        }
      }
    }
    
    // Limpar array de subscrições
    activeSubscriptions = [];
    
    // Limpar objeto de subscrições
    subscriptions = {};

    // Resetar todos os estados
    isTrading = false;
    waitingVirtualLoss = false;
    isAuthorized = false;
    lastContractId = undefined;
    clearTradeTimeout();
    ticksMap.clear();
    
  } catch (error) {
    console.error("Erro ao limpar subscrições:", error);
  }
};

const startBot = async () => {
  updateActivityTimestamp(); // Atualizar timestamp ao iniciar o bot
  await clearSubscriptions();

  
  try {
    if (!isAuthorized) await authorize();
    subscriptions.contracts = subscribeToOpenOrders();
    
    if (!subscriptions.contracts) {
      throw new Error("Falha ao criar subscrições");
    }

    task.start();
    startPingInterval();

    telegramManager.sendMessage("🤖 Bot iniciado e conectado aos serviços Deriv");
  } catch (error) {
    console.error("Erro ao iniciar bot:", error);
    telegramManager.sendMessage("❌ Erro ao iniciar o bot. Tentando parar e limpar as conexões...");
    await stopBot();
  }
};

const stopBot = async () => {
  updateActivityTimestamp(); // Atualizar timestamp ao parar o bot
  clearTradeTimeout();
  lastContractId = undefined;
  backTestLoaded = false;
  currentContractType = undefined;
  stopPingInterval();
  await clearSubscriptions();
  telegramManager.sendMessage("🛑 Bot parado e desconectado dos serviços Deriv");
};

const subscribeToTicks = (symbol: TSymbol) => {
  const ticksStream = apiManager.augmentedSubscribe("ticks_history", {
    ticks_history: symbol,
    end: "latest",
    count: 21 as unknown as undefined,
  });

  const subscription = ticksStream.subscribe((data) => {
    updateActivityTimestamp(); // Atualizar timestamp ao receber ticks

    if (!telegramManager.isRunningBot()) {
      subscription.unsubscribe();
      const index = activeSubscriptions.indexOf(subscription);
      if (index > -1) {
        activeSubscriptions.splice(index, 1);
      }
      return;
    }

    if (data.msg_type === "history") {
      const ticksPrices = data.history?.prices || [];
      const digits = ticksPrices.map((price) => {
        return +price.toFixed(data?.pip_size).slice(-1);
      });
      ticksMap.set(symbol, digits);
    }

    if (data.msg_type === "tick") {
      const tickData = data as TicksStreamResponse;
      const currentPrice = +(tickData.tick?.quote || 0)
        .toFixed(tickData.tick?.pip_size)
        .slice(-1);

      const prevTicks = ticksMap.get(symbol) || [];
      if (prevTicks.length >= 5) {
        prevTicks.shift();
        prevTicks.push(currentPrice);
        ticksMap.set(symbol, prevTicks);
      }
    }

    const currentDigits = ticksMap.get(symbol) || [];
    const lastTick = currentDigits[currentDigits.length - 1];


    if (!isAuthorized || !telegramManager.isRunningBot()) return;

    if (isTrading) return;

    if (lastTick === tradeConfig.entryDigit) {
      updateActivityTimestamp(); // Atualizar timestamp ao identificar sinal
      if(!currentContractType) return;
      
      const amount = moneyManager.calculateNextStake();
      
      if (!checkStakeAndBalance(amount)) {
        return;
      }

      let contractTypeToUse = currentContractType;


      telegramManager.sendMessage(
        `🎯 Sinal identificado!\n` +
        `💰 Valor da entrada: $${amount.toFixed(2)}`
      );

      apiManager.augmentedSend("buy", {
        buy: "1",
        price: 100,
        parameters: {
          symbol,
          currency: "USD",
          basis: "stake",
          duration: tradeConfig.ticksCount,
          duration_unit: "t",
          amount: Number(amount.toFixed(2)),
          contract_type: contractTypeToUse,
        },
      }).then(async (data) => {
        const contractId = data.buy?.contract_id;
        lastContractId = contractId;
        createTradeTimeout();
      }).catch((error) => {
        console.error('Erro ao abrir contrato:', error);
        clearTradeTimeout();
        isTrading = false;
      });
   
      isTrading = true;
    }
  });

  activeSubscriptions.push(subscription);
  return ticksStream;
};

const subscribeToOpenOrders = () => {
  const contractSub = apiManager.augmentedSubscribe("proposal_open_contract");
  
  const subscription = contractSub.subscribe((data) => {
    updateActivityTimestamp();

    if (!telegramManager.isRunningBot()) {
      subscription.unsubscribe();
      const index = activeSubscriptions.indexOf(subscription);
      if (index > -1) {
        activeSubscriptions.splice(index, 1);
      }
      return;
    }

    const contract = data.proposal_open_contract;
    const status = contract?.status;
    const profit = contract?.profit ?? 0;
    const stake = contract?.buy_price || 0;

    handleTradeResult({
      profit,
      stake,
      status: status ?? "open"
    });

  });

  activeSubscriptions.push(subscription);
  return contractSub;
};

const authorize = async () => {
  try {
    await apiManager.authorize(DERIV_TOKEN);
    isAuthorized = true;
    telegramManager.sendMessage("🔐 Bot autorizado com sucesso na Deriv");
    return true;
  } catch (err) {
    isAuthorized = false;
    telegramManager.sendMessage("❌ Erro ao autorizar bot na Deriv");
    return false;
  }
};
// Adicionar verificação periódica do estado do bot
setInterval(async () => {
  if (telegramManager.isRunningBot() && !isTrading && !waitingVirtualLoss && moneyManager.getCurrentBalance() > 0) {
    // Verificar se o bot está "travado"
    const lastActivity = Date.now() - lastActivityTimestamp;
    if (lastActivity > (60_000 * 2)) { // 2 minutos sem atividade
      console.log("Detectado possível travamento do bot, resetando estados...");
      isTrading = false;
      waitingVirtualLoss = false;
      lastActivityTimestamp = Date.now();
      await clearSubscriptions();
    }
  }
}, (30_000)); // 30 segundos

function startPingInterval() {
  pingIntervalId = setInterval(() => {
    apiManager.augmentedSend("ping",);
  }, 30_000);
}

function stopPingInterval() {
  if (pingIntervalId) {
    clearInterval(pingIntervalId);
    pingIntervalId = null;
  }
}

// Adicionar timestamp da última atividade
let lastActivityTimestamp = Date.now();

// Atualizar o timestamp em momentos importantes
const updateActivityTimestamp = () => {
  lastActivityTimestamp = Date.now();
};

function main() {
  apiManager.connection.addEventListener("open", async () => {
    telegramManager.sendMessage("🌐 Conexão WebSocket estabelecida");
    authorize();
    startPingInterval();
  });

  apiManager.connection.addEventListener("close", async () => {
    isAuthorized = false;
    await clearSubscriptions();
    telegramManager.sendMessage("⚠️ Conexão WebSocket fechada");
    stopPingInterval();
  });

  apiManager.connection.addEventListener("error", async (event) => {
    console.error("Erro na conexão:", event);
    telegramManager.sendMessage("❌ Erro na conexão com o servidor Deriv");
    await clearSubscriptions();
    stopPingInterval();
  });

  // Observadores do estado do bot do Telegram
  setInterval(async () => {
    if (telegramManager.isRunningBot() && !subscriptions.contracts) {
      await startBot();
    } else if (
      !telegramManager.isRunningBot() && (subscriptions.contracts)
    ) {
      await stopBot();
    }
  }, 10_000);
}

main();

// const testData = [
//   {
//     open: 6144.88,  
//     high: 6145.601, 
//     low: 6144.469,  
//     close: 6144.469,
//     time: 1754571960
//   },
//   {
//     open: 6144.647, 
//     high: 6145.312, 
//     low: 6144.647,  
//     close: 6144.881,
//     time: 1754572020
//   },
//   {
//     open: 6145.1,
//     high: 6145.527,
//     low: 6144.471,
//     close: 6145.329,
//     time: 1754572080
//   },
//   {
//     open: 6145.336,
//     high: 6145.757,
//     low: 6144.919,
//     close: 6145.033,
//     time: 1754572140
//   },
//   {
//     open: 6145.121,
//     high: 6145.581,
//     low: 6144.261,
//     close: 6145.581,
//     time: 1754572200
//   },
//   {
//     open: 6145.764,
//     high: 6145.962,
//     low: 6145.2,
//     close: 6145.528,
//     time: 1754572260
//   },
//   {
//     open: 6145.782,
//     high: 6145.857,
//     low: 6144.116,
//     close: 6144.959,
//     time: 1754572320
//   },
//   {
//     open: 6145.076,
//     high: 6145.846,
//     low: 6144.671,
//     close: 6145.289,
//     time: 1754572380
//   },
//   {
//     open: 6145.185,
//     high: 6145.365,
//     low: 6144.284,
//     close: 6144.288,
//     time: 1754572440
//   },
//   {
//     open: 6144.495,
//     high: 6144.621,
//     low: 6143.725,
//     close: 6143.753,
//     time: 1754572500
//   },
//   {
//     open: 6143.637,
//     high: 6143.74,
//     low: 6142.053,
//     close: 6142.592,
//     time: 1754572560
//   },
//   {
//     open: 6142.594,
//     high: 6142.835,
//     low: 6142.116,
//     close: 6142.204,
//     time: 1754572620
//   },
//   {
//     open: 6142.269,
//     high: 6142.553,
//     low: 6141.132,
//     close: 6141.602,
//     time: 1754572680
//   },
//   {
//     open: 6141.76,
//     high: 6141.929,
//     low: 6141.023,
//     close: 6141.155,
//     time: 1754572740
//   },
//   {
//     open: 6140.977,
//     high: 6141.206,
//     low: 6139.817,
//     close: 6139.817,
//     time: 1754572800
//   },
//   {
//     open: 6139.907,
//     high: 6141.381,
//     low: 6139.907,
//     close: 6141.132,
//     time: 1754572860
//   },
//   {
//     open: 6141.009,
//     high: 6141.136,
//     low: 6140.222,
//     close: 6140.313,
//     time: 1754572920
//   },
//   {
//     open: 6140.14,
//     high: 6140.662,
//     low: 6139.706,
//     close: 6140.339,
//     time: 1754572980
//   },
//   {
//     open: 6140.149,
//     high: 6140.534,
//     low: 6139.758,
//     close: 6139.955,
//     time: 1754573040
//   },
//   {
//     open: 6140.186,
//     high: 6141.047,
//     low: 6139.899,
//     close: 6140.14,
//     time: 1754573100
//   },
//   {
//     open: 6140.418,
//     high: 6141.411,
//     low: 6140.166,
//     close: 6140.245,
//     time: 1754573160
//   },
//   {
//     open: 6140.261,
//     high: 6140.304,
//     low: 6139.186,
//     close: 6140.042,
//     time: 1754573220
//   },
//   {
//     open: 6140.174,
//     high: 6140.707,
//     low: 6139.876,
//     close: 6140.036,
//     time: 1754573280
//   },
//   {
//     open: 6139.882,
//     high: 6141.294,
//     low: 6139.882,
//     close: 6141.107,
//     time: 1754573340
//   },
//   {
//     open: 6141.096,
//     high: 6142.15,
//     low: 6140.89,
//     close: 6142.146,
//     time: 1754573400
//   },
//   {
//     open: 6142.064,
//     high: 6143.062,
//     low: 6141.641,
//     close: 6141.887,
//     time: 1754573460
//   },
//   {
//     open: 6141.665,
//     high: 6141.689,
//     low: 6140.336,
//     close: 6140.363,
//     time: 1754573520
//   },
//   {
//     open: 6140.459,
//     high: 6140.459,
//     low: 6138.904,
//     close: 6139.281,
//     time: 1754573580
//   },
//   {
//     open: 6139.343,
//     high: 6139.552,
//     low: 6138.856,
//     close: 6138.888,
//     time: 1754573640
//   },
//   {
//     open: 6139.036,
//     high: 6139.036,
//     low: 6138.056,
//     close: 6138.653,
//     time: 1754573700
//   },
//   {
//     open: 6138.803,
//     high: 6138.803,
//     low: 6137.545,
//     close: 6137.952,
//     time: 1754573760
//   },
//   {
//     open: 6137.83,
//     high: 6137.993,
//     low: 6136.786,
//     close: 6136.786,
//     time: 1754573820
//   },
//   {
//     open: 6136.934,
//     high: 6136.934,
//     low: 6135.865,
//     close: 6136.512,
//     time: 1754573880
//   },
//   {
//     open: 6136.47,
//     high: 6136.677,
//     low: 6135.227,
//     close: 6135.227,
//     time: 1754573940
//   },
//   {
//     open: 6135.193,
//     high: 6136.107,
//     low: 6135.193,
//     close: 6136.017,
//     time: 1754574000
//   },
//   {
//     open: 6136.042,
//     high: 6136.042,
//     low: 6135.032,
//     close: 6135.228,
//     time: 1754574060
//   },
//   {
//     open: 6135.303,
//     high: 6136.395,
//     low: 6135.149,
//     close: 6136.395,
//     time: 1754574120
//   },
//   {
//     open: 6136.288,
//     high: 6136.758,
//     low: 6135.726,
//     close: 6135.726,
//     time: 1754574180
//   },
//   {
//     open: 6135.807,
//     high: 6135.96,
//     low: 6134.787,
//     close: 6135.412,
//     time: 1754574240
//   },
//   {
//     open: 6135.024,
//     high: 6135.93,
//     low: 6135.024,
//     close: 6135.646,
//     time: 1754574300
//   },
//   // ---------- candle de formação do padrão ---------- //
//   {
//     open: 6135.73,
//     high: 6136.833,
//     low: 6135.73,
//     close: 6136.223,
//     time: 1754574360
//   },
//   // ---------- candle de formação do padrão ---------- //
//   {
//     open: 6135.986,
//     high: 6136.569,
//     low: 6135.716,
//     close: 6136.007,
//     time: 1754574420
//   },
//   {
//     open: 6135.918,
//     high: 6136.775,
//     low: 6135.726,
//     close: 6135.972,
//     time: 1754574480
//   },
//   {
//     open: 6136.123,
//     high: 6136.815,
//     low: 6135.762,
//     close: 6136.815,
//     time: 1754574540
//   },
//   {
//     open: 6136.536,
//     high: 6137.35,
//     low: 6136.536,
//     close: 6137.276,
//     time: 1754574600
//   },
//   {
//     open: 6137.239,
//     high: 6137.313,
//     low: 6136.265,
//     close: 6137.234,
//     time: 1754574660
//   },
//   {
//     open: 6137.364,
//     high: 6138.309,
//     low: 6137.125,
//     close: 6137.727,
//     time: 1754574720
//   },
//   {
//     open: 6137.816,
//     high: 6138.714,
//     low: 6137.388,
//     close: 6138.686,
//     time: 1754574780
//   },
//   {
//     open: 6138.91,
//     high: 6138.91,
//     low: 6137.79,
//     close: 6138.114,
//     time: 1754574840
//   },
//   {
//     open: 6138.131,
//     high: 6138.501,
//     low: 6137.809,
//     close: 6138.088,
//     time: 1754574900
//   }
// ]


// // const patterns = harmonicDetector.detectAllPatternsRealTime(testData);
// // console.log("Padrões harmônicos detectados em tempo real:", patterns);


// // [
// //   {
// //     type: 'Cypher',
// //     direction: 'bearish',
// //     confidence: 100,
// //     points: { X: 6143.062, A: 6135.032, B: 6136.758, C: 6134.787, D: 6136.833 },
// //     indices: { X: 25, A: 35, B: 37, C: 38, D: 40 },
// //     completion: 100
// //   }
// // ]

// const testData2 =  [
//   {
//     open: 6131.28,  
//     high: 6132.194, 
//     low: 6130.285,  
//     close: 6130.285,
//     time: 1754580480
//   },
//   {
//     open: 6130.363, 
//     high: 6130.594, 
//     low: 6129.898,  
//     close: 6130.015,
//     time: 1754580540
//   },
//   {
//     open: 6130.321, 
//     high: 6131.201, 
//     low: 6130.321,  
//     close: 6130.581,
//     time: 1754580600
//   },
//   {
//     open: 6130.329,
//     high: 6130.329,
//     low: 6129.49,
//     close: 6129.517,
//     time: 1754580660
//   },
//   {
//     open: 6129.455,
//     high: 6129.607,
//     low: 6128.743,
//     close: 6128.874,
//     time: 1754580720
//   },
//   {
//     open: 6128.73,
//     high: 6129.07,
//     low: 6128.216,
//     close: 6128.352,
//     time: 1754580780
//   },
//   {
//     open: 6128.277,
//     high: 6128.689,
//     low: 6127.744,
//     close: 6128.689,
//     time: 1754580840
//   },
//   {
//     open: 6128.593,
//     high: 6129.387,
//     low: 6128.593,
//     close: 6129.102,
//     time: 1754580900
//   },
//   {
//     open: 6128.949,
//     high: 6129.608,
//     low: 6128.723,
//     close: 6129.504,
//     time: 1754580960
//   },
//   {
//     open: 6129.749,
//     high: 6129.955,
//     low: 6129.243,
//     close: 6129.553,
//     time: 1754581020
//   },
//   {
//     open: 6129.629,
//     high: 6130.788,
//     low: 6129.629,
//     close: 6130.16,
//     time: 1754581080
//   },
//   {
//     open: 6130.057,
//     high: 6131.638,
//     low: 6130.057,
//     close: 6131.638,
//     time: 1754581140
//   },
//   {
//     open: 6131.819,
//     high: 6131.953,
//     low: 6131.136,
//     close: 6131.187,
//     time: 1754581200
//   },
//   {
//     open: 6130.916,
//     high: 6131.751,
//     low: 6130.866,
//     close: 6131.57,
//     time: 1754581260
//   },
//   {
//     open: 6131.583,
//     high: 6132.163,
//     low: 6131.11,
//     close: 6131.236,
//     time: 1754581320
//   },
//   {
//     open: 6131.22,
//     high: 6131.22,
//     low: 6129.991,
//     close: 6130.629,
//     time: 1754581380
//   },
//   {
//     open: 6130.479,
//     high: 6131.62,
//     low: 6130.113,
//     close: 6131.501,
//     time: 1754581440
//   },
//   {
//     open: 6131.749,
//     high: 6132.065,
//     low: 6130.92,
//     close: 6131.946,
//     time: 1754581500
//   },
//   {
//     open: 6132.149,
//     high: 6132.546,
//     low: 6131.528,
//     close: 6132.546,
//     time: 1754581560
//   },
//   {
//     open: 6132.642,
//     high: 6133.694,
//     low: 6132.332,
//     close: 6133.694,
//     time: 1754581620
//   },
//   {
//     open: 6133.616,
//     high: 6134.342,
//     low: 6133.138,
//     close: 6133.268,
//     time: 1754581680
//   },
//   {
//     open: 6133.218,
//     high: 6134.603,
//     low: 6133.102,
//     close: 6133.986,
//     time: 1754581740
//   },
//   {
//     open: 6134.089,
//     high: 6134.867,
//     low: 6133.728,
//     close: 6134.461,
//     time: 1754581800
//   },
//   {
//     open: 6134.296,
//     high: 6134.58,
//     low: 6133.913,
//     close: 6134.14,
//     time: 1754581860
//   },
//   {
//     open: 6134.017,
//     high: 6135.673,
//     low: 6134.017,
//     close: 6135.07,
//     time: 1754581920
//   },
//   {
//     open: 6135.036,
//     high: 6135.412,
//     low: 6134.554,
//     close: 6135.112,
//     time: 1754581980
//   },
//   {
//     open: 6135.195,
//     high: 6135.431,
//     low: 6134.226,
//     close: 6134.537,
//     time: 1754582040
//   },
//   {
//     open: 6134.393,
//     high: 6135.247,
//     low: 6134.393,
//     close: 6134.926,
//     time: 1754582100
//   },
//   {
//     open: 6134.789,
//     high: 6134.984,
//     low: 6133.367,
//     close: 6133.367,
//     time: 1754582160
//   },
//   {
//     open: 6133.497,
//     high: 6134.022,
//     low: 6133.335,
//     close: 6133.763,
//     time: 1754582220
//   },
//   {
//     open: 6133.612,
//     high: 6134.151,
//     low: 6132.948,
//     close: 6134.069,
//     time: 1754582280
//   },
//   {
//     open: 6134.345,
//     high: 6134.846,
//     low: 6134.27,
//     close: 6134.27,
//     time: 1754582340
//   },
//   {
//     open: 6134.418,
//     high: 6135.327,
//     low: 6134.418,
//     close: 6135.06,
//     time: 1754582400
//   },
//   {
//     open: 6134.949,
//     high: 6135.136,
//     low: 6133.962,
//     close: 6133.971,
//     time: 1754582460
//   },
//   {
//     open: 6134.244,
//     high: 6134.316,
//     low: 6132.39,
//     close: 6132.458,
//     time: 1754582520
//   },
//   {
//     open: 6132.357,
//     high: 6132.852,
//     low: 6132.265,
//     close: 6132.265,
//     time: 1754582580
//   },
//   // Butterfly point D
//   {
//     open: 6132.307,
//     high: 6132.68,
//     low: 6131.869,
//     close: 6132.391,
//     time: 1754582640
//   },
//   // Butterfly point D

//   {
//     open: 6132.421,
//     high: 6132.927,
//     low: 6132.237,
//     close: 6132.927,
//     time: 1754582700
//   },
//   {
//     open: 6132.935,
//     high: 6133.629,
//     low: 6132.801,
//     close: 6133.201,
//     time: 1754582760
//   },
//   // {
//   //   open: 6133.147,
//   //   high: 6133.786,
//   //   low: 6132.22,
//   //   close: 6132.982,
//   //   time: 1754582820
//   // },
//   // {
//   //   open: 6132.97,
//   //   high: 6134.226,
//   //   low: 6132.923,
//   //   close: 6133.725,
//   //   time: 1754582880
//   // },
//   // {
//   //   open: 6133.503,
//   //   high: 6133.613,
//   //   low: 6132.277,
//   //   close: 6132.623,
//   //   time: 1754582940
//   // },
//   // {
//   //   open: 6132.704,
//   //   high: 6133.392,
//   //   low: 6132.644,
//   //   close: 6132.779,
//   //   time: 1754583000
//   // },
//   // {
//   //   open: 6132.686,
//   //   high: 6132.948,
//   //   low: 6131.988,
//   //   close: 6131.988,
//   //   time: 1754583060
//   // },
//   // {
//   //   open: 6132.246,
//   //   high: 6132.942,
//   //   low: 6131.821,
//   //   close: 6132.744,
//   //   time: 1754583120
//   // },
//   // {
//   //   open: 6132.711,
//   //   high: 6133.92,
//   //   low: 6132.711,
//   //   close: 6133.92,
//   //   time: 1754583180
//   // },
//   // {
//   //   open: 6133.92,
//   //   high: 6134.041,
//   //   low: 6133.314,
//   //   close: 6133.757,
//   //   time: 1754583240
//   // },
//   // {
//   //   open: 6133.763,
//   //   high: 6135.22,
//   //   low: 6133.69,
//   //   close: 6135.22,
//   //   time: 1754583300
//   // },
//   // {
//   //   open: 6135.208,
//   //   high: 6135.354,
//   //   low: 6133.804,
//   //   close: 6134.356,
//   //   time: 1754583360
//   // },
//   // {
//   //   open: 6134.14,
//   //   high: 6134.312,
//   //   low: 6133.494,
//   //   close: 6134.264,
//   //   time: 1754583420
//   // }
// ]

// const patterns = harmonicDetector.detectButterflyPatternRealTime(testData2);

// console.log(patterns);