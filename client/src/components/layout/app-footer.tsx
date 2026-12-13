interface AppFooterProps {
  withSidebarOffset?: boolean;
}

export function AppFooter({ withSidebarOffset = false }: AppFooterProps) {
  return (
    <footer
      className={`border-t border-border bg-card py-6 px-6 text-center text-sm text-muted-foreground ${
        withSidebarOffset ? "lg:ml-64" : ""
      }`}
      data-testid="app-footer"
    >
      <div className="space-y-1">
        <p>
          Desenvolvido pela <strong className="font-semibold text-foreground">Redsun Tecnologia</strong>
        </p>
        <p>CNPJ 34.381.044/0001-20</p>
      </div>
    </footer>
  );
}
