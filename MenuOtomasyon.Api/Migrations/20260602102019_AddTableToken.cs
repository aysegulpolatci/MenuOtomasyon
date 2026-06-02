using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MenuOtomasyon.Api.Migrations
{
    /// <inheritdoc />
    public partial class AddTableToken : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Token",
                table: "Tables",
                type: "TEXT",
                nullable: false,
                defaultValue: "");

            migrationBuilder.CreateIndex(
                name: "IX_Tables_Token",
                table: "Tables",
                column: "Token",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Tables_Token",
                table: "Tables");

            migrationBuilder.DropColumn(
                name: "Token",
                table: "Tables");
        }
    }
}
