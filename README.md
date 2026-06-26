## Proposta

Dado a sensibilidade dos dados em um sistema que cota seguros de veículos, houve uma decisão de controlar o comportamento não-determinístico da LLM com uma modelagem de domínio determinística.

A ideia foi separar o que eram hard rules do negócio; as invariantes. Essas são regras que fazem ou quebram o produto final.

Como decisão de arquitetura, hard rules nessa solução não ficam à cargo de decisão da LLM. São separadas em fluxo de código determinístico. A LLM fica com o que mais se sobressai, interpretação de linguagem. Não é um argumento contra tomada de decisão agêntica de forma geral. Se o projeto tivesse mais features, com certeza várias delas seriam candidatas à tools do agente. Porém o escopo reduzido do teste levou minha interpetação mais para um caso de workflow, onde certas ações precisam ser asseguradas.

Na implementação, modelei o domínio emprestando técnicas do DDD e definindo o Lead como um Rich Domain Model que carrega suas próprias invariantes de negócio. Isso também trouxe vantagens em termos de desenvolvimento de software guiado à IA, onde na minha experiência as regras de negócio costumam ficar espalhadas em diferentes partes da codebase ou até repetidas. 

A centralização das regras em um formato de entidade como o Lead mostrou vantagens na visibilidade, leitura e manuseio ao longo do fluxo. Assim, o próprio Lead se torna responsável por carregar seu estado e as ações que pode desempenhar em cada dado momento do fluxo. 

Nesse exemplo, quando completamos a coleta de dados do Lead, automaticamente de forma determinística o código sabe que é hora de requisitar uma cotação. O mesmo efeito poderia ser alcançado entregando uma ferramenta de request_quote nas mãos da LLM. Entendo que é uma decisão sutil e a forma que arquitetei pode não ser como trabalhem hoje na empresa. Fiquei pendido entre os dois lados e escolhi este caminho puramente pelo pensamento acerca da preciosidade das regras, evitando que um ponto de falha ficasse dependente de "prompt begging". Nesse caso enquanto extrair os dados do usuário fica totalmente à cargo da LLM, a decisão de chamar a ferramenta de cotação ficou de forma determinística guiada pelo código. Dados coletados = cotação solicitada.

### Ferramentas

Escolhi o Mastra como framework agêntico pela minha familiaridade maior com Typescript e pela qualidade da solução que entrega.

Escolhi o autopg como banco de dados para aproximar das soluções desenvolvidas internamente pela Namastex.

Escolhi o Omni como canal de comunicação também pela proximidade das soluções reais da Namastex. Não usei ele propriamente dito porque não havia um WhatsApp real na outra ponta, mas ele foi mockado e as portas da aplicação estão com a configuração pronta para receberem o Omni real.

### Arquitetura

Comecei meio livre e enquanto fui absorvendo os desafios da solução, fui pendendo para o domain modeling com DDD como mencionei acima, e uma espécie de hexagonal para separar portas e adapters, mantendo a solução de domínio desacoplada dos detalhes de infraestrutura. Tenho gostado também no desenvolvimento agêntico de trabalhar com VSA (Vertical Slice Architecture) pela facilidade de descoberta das LLMs quando as coisas que mudam juntas se encontram literalmente na mesma pasta. Mas como aqui tinhamos basicamente uma única feature, não foi necessário chegar à essa estrutura.

### Skills

Foi um desenvolvimento com uso magro de skills. A essencial foi a skill oficial do próprio Mastra para os agentes lidarem corretamente com detalhes do framework. No mais fui lapidando os arquivos de spec para servirem como princípios de projeto para os agentes, visando progressive disclosure e on-demand loading.

### Resultados

Não daria por concluído os resultados que temos hoje, mas ei de encarar o limite da proposta de um take-home e escolher um ponto para dar como finalizado (na verdade foi pq tava passando o prazo mesmo).
O mix entre hard rules determinísticas e capacidades do agente pareceu funcionar bem. Ele segura bem o objetivo da conversa e entrega a cotação corretamente. Tem mais refinamentos que eu gostaria de fazer, tipo ir conversando mais com ele e montar um pacote de eval mais completo. Com certeza ainda tem várias arestas para aparar. 
Fica como resultado principal a organização do problema em código e a estruturação do sistema que trabalha para a LLM, mas que não depende 100% dela, e mantém seus princípios funcionais em código que protege a regra de negócio; sua razão real de ser.
