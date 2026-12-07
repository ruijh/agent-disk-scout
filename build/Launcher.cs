using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

namespace AgentDiskScout
{
    internal static class Program
    {
        [STAThread]
        private static int Main(string[] args)
        {
            try
            {
                string appDir = AppDomain.CurrentDomain.BaseDirectory;
                string bundledNode = Path.Combine(appDir, "runtime", "node.exe");
                string nodeExe = File.Exists(bundledNode) ? bundledNode : "node.exe";
                string serverScript = Path.Combine(appDir, "src", "server.mjs");

                if (!File.Exists(serverScript))
                {
                    MessageBox.Show(
                        "未找到核心程序文件：\n" + serverScript + "\n\n请尝试重新安装 Agent Disk Scout。",
                        "Agent Disk Scout 启动失败",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                    return 1;
                }

                string extraArgs = args.Length > 0 ? " " + string.Join(" ", args) : "";
                var psi = new ProcessStartInfo
                {
                    FileName = nodeExe,
                    Arguments = "\"" + serverScript + "\"" + extraArgs,
                    WorkingDirectory = appDir,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    WindowStyle = ProcessWindowStyle.Hidden
                };

                Process proc = Process.Start(psi);
                if (proc == null)
                {
                    MessageBox.Show(
                        "无法启动本地运行引擎。",
                        "Agent Disk Scout 启动失败",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                    return 1;
                }
                return 0;
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "启动 Agent Disk Scout 时发生错误：\n" + ex.Message,
                    "Agent Disk Scout",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return 1;
            }
        }
    }
}
